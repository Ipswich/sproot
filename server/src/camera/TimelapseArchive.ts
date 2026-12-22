import fs from "fs";
import path from "path";
import { ChildProcessByStdio, spawn } from "child_process";
import { once } from "events";
import { PassThrough, Readable, Writable } from "stream";
import winston from "winston";
import { TIMELAPSE_RESOURCES } from "@sproot/common/utility/Constants";
import {
  getCameraArchiveDirectory,
  getCameraArchivePath,
  getCameraTimelapseDayDirectory,
  getCameraTimelapseDirectory,
} from "./CameraPaths";
import TimelapseStorage from "./TimelapseStorage";
import { trackChildProcess } from "../telemetry/ChildProcesses";

/** Inclusive YYYY-MM-DD days, as named by `TimelapseStorage`. A missing bound is open. */
export type TimelapseDateRange = { from?: string; to?: string };

export type TimelapseArchiveResult =
  { status: "ready"; stream: Readable } | { status: "empty" } | { status: "busy" };

/** Leaves the day directories out of the names in the archive. */
const FLATTEN_DAYS = "--transform=s,^\\./[0-9]\\{4\\}-[0-9][0-9]-[0-9][0-9]/,./,";
const TAR_FILE_CHANGED_EXIT_CODE = 1;

/** Streams a camera's timelapse images as a tar, one download at a time. */
class TimelapseArchive {
  #cameraId: number;
  #storage: TimelapseStorage;
  #logger: winston.Logger;
  #isStreaming: boolean = false;

  constructor(cameraId: number, storage: TimelapseStorage, logger: winston.Logger) {
    this.#cameraId = cameraId;
    this.#storage = storage;
    this.#logger = logger;
  }

  get isStreaming(): boolean {
    return this.#isStreaming;
  }

  /** The stream is destroyed with an error, never ended, when the tar is incomplete. */
  async openAsync(range: TimelapseDateRange = {}): Promise<TimelapseArchiveResult> {
    if (this.#isStreaming) {
      return { status: "busy" };
    }

    this.#isStreaming = true;
    try {
      const images = await this.#getImagePathsAsync(range);
      if (images.length === 0) {
        this.#isStreaming = false;
        return { status: "empty" };
      }

      const stream = await this.#startTarAsync(images);
      stream.once("close", () => {
        this.#isStreaming = false;
      });
      return { status: "ready", stream };
    } catch (error) {
      this.#isStreaming = false;
      throw error;
    }
  }

  /** Deletes the archive file that earlier versions stored on disk. */
  async removeStoredArchiveAsync(): Promise<void> {
    const directory = getCameraArchiveDirectory(this.#cameraId);
    if (!fs.existsSync(directory)) {
      return;
    }

    try {
      await fs.promises.rm(getCameraArchivePath(this.#cameraId), { force: true });
      if ((await fs.promises.readdir(directory)).length === 0) {
        await fs.promises.rmdir(directory);
      }
    } catch (error) {
      this.#logger.warn("Failed to remove the stored timelapse archive", {
        "sproot.camera.id": this.#cameraId,
        err: error,
      });
    }
  }

  /** Paths relative to the timelapse directory, oldest first. */
  async #getImagePathsAsync({ from, to }: TimelapseDateRange): Promise<string[]> {
    const images: string[] = [];
    for (const day of await this.#storage.getDayNamesAsync()) {
      if ((from !== undefined && day < from) || (to !== undefined && day > to)) {
        continue;
      }
      const files = await fs.promises.readdir(getCameraTimelapseDayDirectory(this.#cameraId, day));
      images.push(
        ...files
          .filter((file) => file.endsWith(".jpg"))
          .sort()
          .map((file) => `${day}/${file}`),
      );
    }
    return images;
  }

  async #startTarAsync(images: string[]): Promise<Readable> {
    const tar: ChildProcessByStdio<Writable, Readable, Readable> = trackChildProcess(
      "tar",
      spawn(
        "nice",
        [
          ...["-n", "19", "ionice", "-c", "3"],
          ...["tar", "--create", "--file=-", FLATTEN_DAYS],
          ...["-C", path.resolve(TIMELAPSE_RESOURCES), "."],
          ...["-C", path.resolve(getCameraTimelapseDirectory(this.#cameraId))],
          ...["--null", "--files-from=-"],
        ],
        { stdio: ["pipe", "pipe", "pipe"] },
      ),
      [0, TAR_FILE_CHANGED_EXIT_CODE],
    );
    // A tar that exits early closes its input. Its exit code reports the failure.
    tar.stdin.on("error", () => {});
    await once(tar, "spawn");

    const output = new PassThrough();
    let errorOutput = "";
    tar.stderr.on("data", (chunk: Buffer) => {
      errorOutput = (errorOutput + chunk.toString()).slice(-1000);
    });
    tar.once("close", (code) => {
      if (output.destroyed) {
        return;
      }
      // GNU tar exits with 1 when an image was still being written; the archive is still valid.
      if (code === 0 || code === TAR_FILE_CHANGED_EXIT_CODE) {
        output.end();
        return;
      }
      this.#logger.error("Failed to create timelapse archive", {
        "sproot.camera.id": this.#cameraId,
        err: new Error(`tar exited with code ${code}: ${errorOutput}`),
      });
      output.destroy(new Error("Failed to create timelapse archive"));
    });
    output.once("close", () => {
      tar.stdout.destroy();
      tar.kill();
    });

    tar.stdout.pipe(output, { end: false });
    tar.stdin.end(images.map((image) => `./${image}\0`).join(""));
    return output;
  }
}

export default TimelapseArchive;
