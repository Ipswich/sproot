import { TIMELAPSE_DIRECTORY } from "@sproot/common/utility/Constants";
import { sortDirectoryByStatsAsync } from "@sproot/common/utility/Files";
import fs, { createWriteStream } from "fs";
import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import winston from "winston";
import Timelapse from "./Timelapse";
import TimelapseArchive, { TimelapseArchiveResult, TimelapseDateRange } from "./TimelapseArchive";
import { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import { TimeExpressionResolver } from "../automation/conditions/TimeExpressionResolver";
import {
  getCameraImageDirectory,
  getCameraLatestImagePath,
  getCameraTimelapseDirectory,
} from "./CameraPaths";

type AddImageToTimelapseFunction = (filename: string, directory: string) => Promise<void>;
type StoredImage = { name: string; stats: fs.Stats };

const BYTES_PER_MEBIBYTE = 1024 * 1024;

class ImageCapture {
  #cameraId: number;
  #timelapse: Timelapse;
  #archive: TimelapseArchive;
  #timelapseImageCount: number = 0;
  #timelapseImageBytes: number = 0;
  #logger: winston.Logger;
  #isRunningImageRetention: boolean = false;

  constructor(
    cameraIdOrLogger: number | winston.Logger,
    addImageToTimelapseFunction?: AddImageToTimelapseFunction,
    logger?: winston.Logger,
    timeExpressionResolver: TimeExpressionResolver = TimeExpressionResolver.createNoop(),
  ) {
    if (typeof cameraIdOrLogger === "number") {
      this.#cameraId = cameraIdOrLogger;
      this.#logger = logger!;
      this.#archive = new TimelapseArchive(this.#cameraId, this.#logger);
      this.#timelapse = new Timelapse(
        cameraIdOrLogger,
        async (filename: string, directory: string) => {
          await addImageToTimelapseFunction!(filename, directory);
          await this.#countAddedImageAsync(path.join(directory, filename));
        },
        this.#logger,
        timeExpressionResolver,
      );
      return;
    }

    this.#cameraId = 1;
    this.#logger = cameraIdOrLogger;
    this.#archive = new TimelapseArchive(this.#cameraId, this.#logger);
    this.#timelapse = new Timelapse(
      async (filename: string, directory: string) => {
        const latestImage = await this.getLatestImageAsync();
        if (!latestImage) {
          return;
        }

        await fs.promises.mkdir(directory, { recursive: true });
        const outputPath = path.join(directory, filename);
        await fs.promises.writeFile(outputPath, latestImage as unknown as Uint8Array);
        await this.#countAddedImageAsync(outputPath);
      },
      this.#logger,
      undefined,
      timeExpressionResolver,
    );
  }

  updateTimelapseSettings(settings: SDBCameraSettings): void {
    this.#timelapse.updateSettings(settings);
  }

  async captureImageAsync(
    fileName: string,
    url: string,
    headers: Record<string, string>,
    directory = getCameraImageDirectory(this.#cameraId),
  ): Promise<boolean> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "GET",
        headers,
      });
      if (!response.ok || !response.body) {
        this.#logger.error("Image capture was unsuccessful", {
          "sproot.camera.upstream.status_code": response.status,
          "sproot.camera.image.path": path.join(directory, fileName),
        });
        return false;
      }

      await fs.promises.mkdir(directory, { recursive: true });
      const outputPath = path.join(directory, fileName);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(outputPath));

      this.#logger.info(`Image captured. Filename: ${outputPath}`);
      return true;
    } catch (e) {
      this.#logger.error("Image capture failed", {
        "sproot.camera.image.path": path.join(directory, fileName),
        err: e,
      });
      return false;
    }
  }

  async captureLatestImageAsync(url: string, headers: Record<string, string>): Promise<boolean> {
    return this.captureImageAsync(
      "latest.jpg",
      url,
      headers,
      getCameraImageDirectory(this.#cameraId),
    );
  }

  async getLatestImageAsync(): Promise<Buffer | null> {
    const imagePath = getCameraLatestImagePath(this.#cameraId);
    if (!fs.existsSync(imagePath)) {
      return null;
    }

    return fs.promises.readFile(imagePath);
  }

  /** Removes files left by earlier versions and counts the images already on disk. */
  async initializeAsync(): Promise<void> {
    await this.#archive.removeStoredArchiveAsync();
    await this.#refreshImageTotalsAsync(getCameraTimelapseDirectory(this.#cameraId));
  }

  /** Counted at startup and on each retention run, and adjusted as images are added. */
  getTimelapseImageCount(): number {
    return this.#timelapseImageCount;
  }

  getTimelapseImageBytes(): number {
    return this.#timelapseImageBytes;
  }

  async openTimelapseArchiveAsync(range?: TimelapseDateRange): Promise<TimelapseArchiveResult> {
    if (this.#isRunningImageRetention) {
      return { status: "busy" };
    }
    return this.#archive.openAsync(range);
  }

  async clearAllImagesAsync(
    directory = getCameraTimelapseDirectory(this.#cameraId),
  ): Promise<boolean> {
    if (this.#archive.isStreaming) {
      return false;
    }
    if (!fs.existsSync(directory)) {
      this.#logger.info(`Directory does not exist, nothing to clear: ${directory}`);
      return true;
    }

    const entries = await fs.promises.readdir(directory, { withFileTypes: true });
    for (const dirent of entries) {
      const targetPath = path.join(directory, dirent.name);
      try {
        if (!dirent.isDirectory()) {
          await fs.promises.unlink(targetPath);
        }
      } catch (e) {
        this.#logger.warn("Failed to remove image", {
          "sproot.camera.image.path": targetPath,
          err: e,
        });
      }
    }

    await this.#refreshImageTotalsAsync(directory);
    this.#logger.info(`All files cleared from ${directory}`);
    return true;
  }

  async runImageRetentionAsync(
    retentionSize: number = 0,
    retentionDays: number = 0,
    now = new Date(),
    directory = TIMELAPSE_DIRECTORY,
  ): Promise<void> {
    const timelapseDirectory =
      directory === TIMELAPSE_DIRECTORY ? getCameraTimelapseDirectory(this.#cameraId) : directory;

    if (this.#isRunningImageRetention || this.#archive.isStreaming) {
      return;
    }
    if (!fs.existsSync(timelapseDirectory)) {
      return;
    }

    this.#isRunningImageRetention = true;
    try {
      const images = await getImagesOldestFirstAsync(timelapseDirectory);
      const maxRetentionSizeMB = retentionSize ?? Infinity;
      const retentionPeriodInMS = (retentionDays || 0) * 24 * 60 * 60 * 1000;
      const cutoffTime = now.getTime() - retentionPeriodInMS;
      let remainingCount = images.length;
      let remainingBytes = getTotalBytes(images);

      for (const { name, stats } of images) {
        const directorySizeMB = remainingBytes / BYTES_PER_MEBIBYTE;
        const oversizedStorage = directorySizeMB > maxRetentionSizeMB;
        const exceededRetentionPeriod =
          retentionPeriodInMS > 0 && stats.mtime.getTime() < cutoffTime;
        if (!oversizedStorage && !exceededRetentionPeriod) {
          break;
        }

        try {
          await fs.promises.access(name, fs.constants.R_OK | fs.constants.W_OK);
          await fs.promises.rm(name);
        } catch (e) {
          this.#logger.warn("Cannot delete file for retention check. Skipping.", {
            "sproot.camera.image.path": name,
            err: e,
          });
          continue;
        }
        remainingCount -= 1;
        remainingBytes -= stats.size;

        const reasons = [];
        if (oversizedStorage) {
          reasons.push(
            `Size limit exceeded (${directorySizeMB.toFixed(2)} MB > ${maxRetentionSizeMB} MB)`,
          );
        }
        if (exceededRetentionPeriod) {
          reasons.push(
            `Retention period exceeded (${stats.mtime.toISOString()} < ${new Date(cutoffTime).toISOString()})`,
          );
        }
        this.#logger.debug(`Removed old image: ${name}, ${reasons.join(", ")}`);
      }

      this.#timelapseImageCount = remainingCount;
      this.#timelapseImageBytes = remainingBytes;
    } finally {
      this.#isRunningImageRetention = false;
    }
  }

  async #refreshImageTotalsAsync(directory: string): Promise<void> {
    const images = await getImagesOldestFirstAsync(directory);
    this.#timelapseImageCount = images.length;
    this.#timelapseImageBytes = getTotalBytes(images);
  }

  async #countAddedImageAsync(imagePath: string): Promise<void> {
    try {
      const { size } = await fs.promises.stat(imagePath);
      this.#timelapseImageCount += 1;
      this.#timelapseImageBytes += size;
    } catch {
      // A failed capture leaves no file to count.
    }
  }

  [Symbol.dispose](): void {
    this.#timelapse[Symbol.dispose]();
  }
}

async function getImagesOldestFirstAsync(directory: string): Promise<StoredImage[]> {
  return (
    (await sortDirectoryByStatsAsync(
      directory,
      (a, b) => a.stats.mtime.getTime() - b.stats.mtime.getTime(),
    )) ?? []
  );
}

function getTotalBytes(images: StoredImage[]): number {
  return images.reduce((total, { stats }) => total + stats.size, 0);
}

export default ImageCapture;
