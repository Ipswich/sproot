import fs from "fs";
import path from "path";
import winston from "winston";
import { createDateStamp, sortDirectoryByStatsAsync } from "@sproot/common/utility/Files";
import { getCameraTimelapseDirectory } from "./CameraPaths";

type StoredImage = { name: string; stats: fs.Stats };
type StoredDay = { directory: string; images: StoredImage[]; bytes: number };

const BYTES_PER_MEBIBYTE = 1024 * 1024;
const DAY_DIRECTORY = /^\d{4}-\d{2}-\d{2}$/;
const FILE_NAME_DATE = /_(\d{4}-\d{2}-\d{2})-\d{2}-\d{2}\.jpg$/;

/**
 * A camera's timelapse images, in one YYYY-MM-DD directory per day. A day is the date its capture
 * window started, so a window that crosses midnight stays together.
 */
class TimelapseStorage {
  #cameraId: number;
  #logger: winston.Logger;
  #imageCount: number = 0;
  #imageBytes: number = 0;

  constructor(cameraId: number, logger: winston.Logger) {
    this.#cameraId = cameraId;
    this.#logger = logger;
  }

  /** Counted by `initializeAsync` and each retention run, and adjusted as images are added. */
  get imageCount(): number {
    return this.#imageCount;
  }

  get imageBytes(): number {
    return this.#imageBytes;
  }

  get #directory(): string {
    return getCameraTimelapseDirectory(this.#cameraId);
  }

  async initializeAsync(): Promise<void> {
    await this.#moveImagesIntoDaysAsync();
    this.#setTotals(await this.#getDaysAsync());
  }

  /** Oldest first. */
  async getDayNamesAsync(): Promise<string[]> {
    if (!fs.existsSync(this.#directory)) {
      return [];
    }
    const entries = await fs.promises.readdir(this.#directory, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && DAY_DIRECTORY.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  }

  /** Oldest first. A day whose captures all failed has a directory but no images. */
  async getDaysWithImagesAsync(): Promise<string[]> {
    const days: string[] = [];
    for (const day of await this.getDayNamesAsync()) {
      const files = await readDirectoryIfPresentAsync(path.join(this.#directory, day));
      if (files.some((file) => file.endsWith(".jpg"))) {
        days.push(day);
      }
    }
    return days;
  }

  async countAddedImageAsync(imagePath: string): Promise<void> {
    try {
      const { size } = await fs.promises.stat(imagePath);
      this.#imageCount += 1;
      this.#imageBytes += size;
    } catch {
      // A failed capture leaves no file to count.
    }
  }

  /**
   * Removes each day whose last image is past the retention period or that never got one, then the
   * oldest days until the rest fit the size limit. The newest day is only trimmed, oldest image first, when it is over the
   * size limit by itself.
   */
  async applyRetentionAsync(
    maxSizeMB: number,
    retentionDays: number,
    now: Date = new Date(),
  ): Promise<void> {
    const days = await this.#getDaysAsync();
    const newestDay = days.at(-1);
    // Counting calendar days keeps the cutoff at the same time of day when the clocks change.
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - retentionDays);
    const isOversized = () => totalBytes(days) > maxSizeMB * BYTES_PER_MEBIBYTE;

    for (const day of days) {
      const lastImage = day.images.at(-1);
      const isExpired =
        retentionDays > 0 && lastImage !== undefined && lastImage.stats.mtime < cutoff;
      const isEmpty = lastImage === undefined;
      if (isExpired || (day !== newestDay && (isEmpty || isOversized()))) {
        await this.#removeDayAsync(day);
        this.#logger.debug(`Removed timelapse images for ${path.basename(day.directory)}`, {
          "sproot.camera.id": this.#cameraId,
        });
      }
    }

    if (newestDay && isOversized()) {
      await this.#removeImagesAsync(newestDay, isOversized);
    }

    this.#setTotals(days);
  }

  async clearAsync(): Promise<void> {
    const days = await this.#getDaysAsync();
    for (const day of days) {
      await this.#removeDayAsync(day);
    }
    this.#setTotals(days);
  }

  /** Files images that earlier versions stored in a single directory under their capture date. */
  async #moveImagesIntoDaysAsync(): Promise<void> {
    if (!fs.existsSync(this.#directory)) {
      return;
    }

    const entries = await fs.promises.readdir(this.#directory, { withFileTypes: true });
    for (const { name } of entries.filter((e) => e.isFile() && e.name.endsWith(".jpg"))) {
      const imagePath = path.join(this.#directory, name);
      try {
        const day =
          FILE_NAME_DATE.exec(name)?.[1] ??
          createDateStamp((await fs.promises.stat(imagePath)).mtime);
        const dayDirectory = path.join(this.#directory, day);
        await fs.promises.mkdir(dayDirectory, { recursive: true });
        await fs.promises.rename(imagePath, path.join(dayDirectory, name));
      } catch (e) {
        this.#logger.warn("Failed to move timelapse image into its day", {
          "sproot.camera.id": this.#cameraId,
          "sproot.camera.image.path": imagePath,
          err: e,
        });
      }
    }
  }

  async #getDaysAsync(): Promise<StoredDay[]> {
    const days: StoredDay[] = [];
    for (const name of await this.getDayNamesAsync()) {
      const directory = path.join(this.#directory, name);
      const images =
        (await sortDirectoryByStatsAsync(
          directory,
          (a, b) => a.stats.mtime.getTime() - b.stats.mtime.getTime(),
        )) ?? [];
      const bytes = images.reduce((total, { stats }) => total + stats.size, 0);
      days.push({ directory, images, bytes });
    }
    return days;
  }

  async #removeDayAsync(day: StoredDay): Promise<void> {
    await this.#removeImagesAsync(day);
    if (day.images.length > 0) {
      return;
    }
    try {
      await fs.promises.rmdir(day.directory);
    } catch (e) {
      this.#logger.warn("Failed to remove timelapse directory", {
        "sproot.camera.id": this.#cameraId,
        "sproot.camera.image.path": day.directory,
        err: e,
      });
    }
  }

  /** Removes images from the disk and from `day`, oldest first, while `shouldContinue` is true. */
  async #removeImagesAsync(day: StoredDay, shouldContinue: () => boolean = () => true) {
    for (const image of [...day.images]) {
      if (!shouldContinue()) {
        return;
      }
      try {
        await fs.promises.access(image.name, fs.constants.R_OK | fs.constants.W_OK);
        await fs.promises.rm(image.name);
      } catch (e) {
        this.#logger.warn("Failed to remove timelapse image", {
          "sproot.camera.id": this.#cameraId,
          "sproot.camera.image.path": image.name,
          err: e,
        });
        continue;
      }
      day.images.splice(day.images.indexOf(image), 1);
      day.bytes -= image.stats.size;
    }
  }

  #setTotals(days: StoredDay[]): void {
    this.#imageCount = days.reduce((total, { images }) => total + images.length, 0);
    this.#imageBytes = totalBytes(days);
  }
}

/** Returns no files when the directory was removed since it was listed. */
async function readDirectoryIfPresentAsync(directory: string): Promise<string[]> {
  try {
    return await fs.promises.readdir(directory);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw e;
  }
}

function totalBytes(days: StoredDay[]): number {
  return days.reduce((total, { bytes }) => total + bytes, 0);
}

export default TimelapseStorage;
