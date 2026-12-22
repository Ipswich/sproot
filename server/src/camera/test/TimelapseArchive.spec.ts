import { assert } from "chai";
import { execFileSync } from "child_process";
import { once } from "events";
import fs from "fs";
import os from "os";
import path from "path";
import sinon from "sinon";
import { Readable } from "stream";
import { buffer } from "stream/consumers";
import winston from "winston";
import * as Constants from "@sproot/common/utility/Constants";
import TimelapseArchive, { TimelapseDateRange } from "../TimelapseArchive";
import {
  getCameraArchiveDirectory,
  getCameraArchivePath,
  getCameraTimelapseDayDirectory,
} from "../CameraPaths";
import TimelapseStorage from "../TimelapseStorage";

describe("TimelapseArchive.ts tests", function () {
  const originalImageDirectory = Constants.IMAGE_DIRECTORY;
  const originalPath = process.env["PATH"];
  let tempDir: string;
  let logger: winston.Logger;
  let archive: TimelapseArchive;

  beforeEach(function () {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "timelapse-archive-test-"));
    Object.defineProperty(Constants, "IMAGE_DIRECTORY", { value: tempDir, configurable: true });
    logger = winston.createLogger({ silent: true });
    archive = new TimelapseArchive(1, new TimelapseStorage(1, logger), logger);
  });

  afterEach(function () {
    process.env["PATH"] = originalPath;
    Object.defineProperty(Constants, "IMAGE_DIRECTORY", {
      value: originalImageDirectory,
      configurable: true,
    });
    sinon.restore();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function addImage(name: string, contents: string = name, day: string = "2026-03-01"): void {
    const directory = getCameraTimelapseDayDirectory(1, day);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, name), contents);
  }

  async function openStreamAsync(range?: TimelapseDateRange): Promise<Readable> {
    const result = await archive.openAsync(range);
    if (result.status !== "ready") {
      throw new Error(`Expected an archive, got ${result.status}`);
    }
    return result.stream;
  }

  async function getArchivedImagesAsync(range?: TimelapseDateRange): Promise<string[]> {
    const tar = await buffer(await openStreamAsync(range));
    return execFileSync("tar", ["-t"], { input: tar })
      .toString()
      .split("\n")
      .filter((name) => name.endsWith(".jpg"));
  }

  /** Puts a stand-in for the archive command first on the PATH. */
  function replaceArchiveCommand(script: string): void {
    const directory = path.join(tempDir, "bin");
    fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory, "nice"), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    process.env["PATH"] = `${directory}:${originalPath}`;
  }

  it("streams every day in one directory, oldest first, along with the timelapse script", async function () {
    addImage("cam_2026-03-02-08-00.jpg", "second", "2026-03-02");
    addImage("cam_2026-03-01-08-00.jpg", "first");
    addImage("notes.txt");

    const tar = await buffer(await openStreamAsync());

    const names = execFileSync("tar", ["-t"], { input: tar }).toString().trim().split("\n");
    assert.include(names, "./generate-timelapse.sh");
    assert.notInclude(names, "./notes.txt");
    assert.deepEqual(names.slice(-2), ["./cam_2026-03-01-08-00.jpg", "./cam_2026-03-02-08-00.jpg"]);
    const contents = execFileSync("tar", ["-xO", "./cam_2026-03-01-08-00.jpg"], { input: tar });
    assert.equal(contents.toString(), "first");
  });

  it("archives names that would otherwise be read as options or split", async function () {
    addImage("--checkpoint=1_2026-03-01-08-00.jpg");
    addImage("back shelf_2026-03-01-08-05.jpg");

    assert.deepEqual(await getArchivedImagesAsync(), [
      "./--checkpoint=1_2026-03-01-08-00.jpg",
      "./back shelf_2026-03-01-08-05.jpg",
    ]);
  });

  it("includes both ends of a date range, and leaves a missing end open", async function () {
    for (const day of ["01", "02", "03", "04"]) {
      addImage(`cam_2026-03-${day}-23-59.jpg`, "image", `2026-03-${day}`);
    }
    const names = (...days: string[]) => days.map((day) => `./cam_2026-03-${day}-23-59.jpg`);

    assert.deepEqual(
      await getArchivedImagesAsync({ from: "2026-03-02", to: "2026-03-03" }),
      names("02", "03"),
    );
    assert.deepEqual(await getArchivedImagesAsync({ from: "2026-03-03" }), names("03", "04"));
    assert.deepEqual(await getArchivedImagesAsync({ to: "2026-03-01" }), names("01"));
  });

  it("selects an overnight image by the day it is stored under", async function () {
    addImage("cam_2026-03-01-21-00.jpg");
    addImage("cam_2026-03-02-08-00.jpg");
    addImage("cam_2026-03-02-21-00.jpg", "next night", "2026-03-02");

    assert.deepEqual(await getArchivedImagesAsync({ from: "2026-03-01", to: "2026-03-01" }), [
      "./cam_2026-03-01-21-00.jpg",
      "./cam_2026-03-02-08-00.jpg",
    ]);
  });

  it("reports when there is nothing to archive, and can be opened again", async function () {
    assert.deepEqual(await archive.openAsync(), { status: "empty" });

    addImage("cam_2026-03-01-08-00.jpg");
    assert.deepEqual(await archive.openAsync({ from: "2026-03-02" }), { status: "empty" });
    assert.isFalse(archive.isStreaming);
    assert.lengthOf(await getArchivedImagesAsync(), 1);
  });

  it("allows one download at a time, until it finishes", async function () {
    addImage("cam_2026-03-01-08-00.jpg");
    const stream = await openStreamAsync();

    assert.isTrue(archive.isStreaming);
    assert.deepEqual(await archive.openAsync(), { status: "busy" });

    await buffer(stream);
    assert.isFalse(archive.isStreaming);
    assert.lengthOf(await getArchivedImagesAsync(), 1);
  });

  it("stops tar and allows another download when one is cancelled", async function () {
    const pidFile = path.join(tempDir, "pid");
    addImage("cam_2026-03-01-08-00.jpg");
    replaceArchiveCommand(`echo $$ > "${pidFile}.tmp"; mv "${pidFile}.tmp" "${pidFile}"
printf started; exec sleep 30`);
    const stream = await openStreamAsync();
    await once(stream, "readable");
    const pid = Number(fs.readFileSync(pidFile, "utf8"));

    stream.destroy();
    await once(stream, "close");

    assert.isFalse(archive.isStreaming);
    const isRunning = () => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    for (let attempt = 0; attempt < 50 && isRunning(); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.isFalse(isRunning());
  });

  it("fails the stream, instead of ending it, when tar fails part way", async function () {
    const error = sinon.stub(logger, "error");
    addImage("cam_2026-03-01-08-00.jpg");
    replaceArchiveCommand("printf partial; echo 'read error' >&2; exit 2");

    const failure = await buffer(await openStreamAsync()).then(
      () => null,
      (e: Error) => e,
    );

    assert.instanceOf(failure, Error);
    assert.isTrue(error.calledOnce);
    assert.include(
      ((error.firstCall.args as unknown[])[1] as { err: Error }).err.message,
      "read error",
    );
    assert.isFalse(archive.isStreaming);
  });

  it("completes the stream when tar only warns that a file changed", async function () {
    addImage("cam_2026-03-01-08-00.jpg");
    replaceArchiveCommand("printf complete; exit 1");

    assert.equal((await buffer(await openStreamAsync())).toString(), "complete");
  });

  it("rejects when the archive command cannot be started, and can be opened again", async function () {
    addImage("cam_2026-03-01-08-00.jpg");
    process.env["PATH"] = path.join(tempDir, "missing");

    const failure = await archive.openAsync().then(
      () => null,
      (e: NodeJS.ErrnoException) => e,
    );

    assert.equal(failure?.code, "ENOENT");
    assert.isFalse(archive.isStreaming);
  });

  describe("removeStoredArchiveAsync", function () {
    it("removes the stored archive and its empty directory", async function () {
      fs.mkdirSync(getCameraArchiveDirectory(1), { recursive: true });
      fs.writeFileSync(getCameraArchivePath(1), "old archive");

      await archive.removeStoredArchiveAsync();

      assert.isFalse(fs.existsSync(getCameraArchiveDirectory(1)));
    });

    it("keeps other files in the directory, and does nothing without one", async function () {
      await archive.removeStoredArchiveAsync();
      const other = path.join(getCameraArchiveDirectory(1), "mine.tar");
      fs.mkdirSync(getCameraArchiveDirectory(1), { recursive: true });
      fs.writeFileSync(getCameraArchivePath(1), "old archive");
      fs.writeFileSync(other, "kept");

      await archive.removeStoredArchiveAsync();

      assert.isFalse(fs.existsSync(getCameraArchivePath(1)));
      assert.isTrue(fs.existsSync(other));
    });
  });
});
