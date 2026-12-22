import { assert } from "chai";
import fs from "fs";
import os from "os";
import path from "path";
import sinon from "sinon";
import winston from "winston";
import * as Constants from "@sproot/common/utility/Constants";
import CameraFileCleanup from "../CameraFileCleanup";

describe("CameraFileCleanup.ts tests", function () {
  const originalImageDirectory = Constants.IMAGE_DIRECTORY;
  const now = new Date("2026-03-01T12:00:00Z");
  const daysLater = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  let tempDir: string;
  let logger: winston.Logger;
  let cleanup: CameraFileCleanup;

  beforeEach(function () {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "camera-file-cleanup-test-"));
    Object.defineProperty(Constants, "IMAGE_DIRECTORY", { value: tempDir, configurable: true });
    logger = winston.createLogger({ silent: true });
    cleanup = new CameraFileCleanup(logger);
  });

  afterEach(function () {
    sinon.restore();
    Object.defineProperty(Constants, "IMAGE_DIRECTORY", {
      value: originalImageDirectory,
      configurable: true,
    });
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function addFiles(name: string): void {
    fs.mkdirSync(path.join(tempDir, name, "timelapse", "2026-02-01"), { recursive: true });
    fs.writeFileSync(path.join(tempDir, name, "timelapse", "2026-02-01", "a.jpg"), "image");
  }

  async function waitUntilEmptyAsync(): Promise<void> {
    const deadline = performance.now() + 1500;
    while (fs.readdirSync(tempDir).length > 0 && performance.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.isEmpty(fs.readdirSync(tempDir));
  }

  it("removes a deleted camera's files", async function () {
    addFiles("3");

    await cleanup.discardAsync(3);

    assert.isFalse(fs.existsSync(path.join(tempDir, "3")));
    await waitUntilEmptyAsync();
  });

  it("does nothing for a camera without files", async function () {
    await cleanup.discardAsync(3);
    await cleanup.setAsideAsync(3);

    assert.isEmpty(fs.readdirSync(tempDir));
  });

  it("finishes an interrupted removal in the next run", async function () {
    const rm = sinon.stub(fs.promises, "rm").rejects(new Error("interrupted"));
    addFiles("3");
    await cleanup.discardAsync(3);
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(fs.readdirSync(tempDir)[0]!, /^deleted-3-\d+$/);

    rm.restore();
    await cleanup.runAsync([], now);

    assert.isEmpty(fs.readdirSync(tempDir));
  });

  for (const name of ["3", "unused-3-1767225600000"]) {
    it(`warns about ${name} once, and removes it after 30 days`, async function () {
      addFiles(name);
      const warn = sinon.spy(logger, "warn");

      await cleanup.runAsync([1], now);
      await new CameraFileCleanup(logger).runAsync([1], daysLater(29.9));
      assert.deepEqual(fs.readdirSync(tempDir), [name]);
      assert.isTrue(warn.calledOnce);

      await cleanup.runAsync([1], daysLater(30));
      assert.isEmpty(fs.readdirSync(tempDir));
    });
  }

  it("starts the wait again when a camera returns and disappears", async function () {
    addFiles("3");
    await cleanup.runAsync([], now);
    await cleanup.runAsync([3], daysLater(20));
    assert.deepEqual(fs.readdirSync(path.join(tempDir, "3")), ["timelapse"]);

    await cleanup.runAsync([], daysLater(40));
    await cleanup.runAsync([], daysLater(69));

    assert.deepEqual(fs.readdirSync(tempDir), ["3"]);
  });

  it("starts the wait again when the date cannot be read", async function () {
    addFiles("3");
    fs.writeFileSync(path.join(tempDir, "3", ".unused-since"), "");

    await cleanup.runAsync([], now);

    const marker = fs.readFileSync(path.join(tempDir, "3", ".unused-since"), "utf8");
    assert.equal(marker, now.toISOString());
  });

  it("keeps existing cameras, and anything it does not recognize", async function () {
    for (const name of ["1", "2", "holiday-photos", "3-copy"]) {
      addFiles(name);
    }
    fs.writeFileSync(path.join(tempDir, "4"), "a file");

    await cleanup.runAsync([1, 2], now);
    await cleanup.runAsync([1, 2], daysLater(365));

    assert.sameMembers(fs.readdirSync(tempDir), ["1", "2", "holiday-photos", "3-copy", "4"]);
  });

  it("sets earlier files aside, so a new camera starts empty", async function () {
    addFiles("3");

    await cleanup.setAsideAsync(3);

    const [name, ...others] = fs.readdirSync(tempDir);
    assert.match(name!, /^unused-3-\d+$/);
    assert.isEmpty(others);
    assert.isTrue(fs.existsSync(path.join(tempDir, name!, "timelapse/2026-02-01/a.jpg")));
  });

  it("tries every directory before reporting a failure", async function () {
    addFiles("deleted-3-1");
    addFiles("deleted-4-1");
    const rm = sinon.stub(fs.promises, "rm");
    rm.callThrough();
    rm.withArgs(path.join(tempDir, "deleted-3-1")).rejects(new Error("disk error"));

    const error = await cleanup.runAsync([], now).catch((e: Error) => e);

    assert.instanceOf(error, AggregateError);
    assert.deepEqual(fs.readdirSync(tempDir), ["deleted-3-1"]);
  });

  it("does nothing when there is no image directory", async function () {
    fs.rmSync(tempDir, { recursive: true });
    await cleanup.runAsync([], now);
    assert.isFalse(fs.existsSync(tempDir));
  });
});
