import fs from "fs";
import path from "path";
import winston from "winston";
import { IMAGE_DIRECTORY } from "@sproot/common/utility/Constants";
import { getCameraImageDirectory } from "./CameraPaths";

const CAMERA_DIRECTORY = /^\d+$/;
/** Files of a deleted camera, removed as soon as possible. */
const DELETED_PREFIX = "deleted-";
/** Files found under the id of a new camera, removed once they have been unused for long enough. */
const UNUSED_PREFIX = "unused-";
const UNUSED_SINCE_FILE = ".unused-since";
const UNUSED_RETENTION_DAYS = 30;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Removes the files of cameras that no longer exist. A directory without a camera is kept for a
 * while, since restoring a database backup can leave out a camera that another backup still has.
 */
class CameraFileCleanup {
  #logger: winston.Logger;
  #removing = new Set<string>();

  constructor(logger: winston.Logger) {
    this.#logger = logger;
  }

  /**
   * Renames a deleted camera's directory, so its files are never read as another camera's, and
   * removes it in the background. An interrupted removal is finished by `runAsync`.
   */
  async discardAsync(cameraId: number): Promise<void> {
    const name = await this.#renameAsync(cameraId, DELETED_PREFIX);
    if (name) {
      void this.#removeAsync(name).catch((err: unknown) => this.#logFailure(name, err));
    }
  }

  /** Moves files left under a new camera's id out of its way. */
  async setAsideAsync(cameraId: number): Promise<void> {
    const name = await this.#renameAsync(cameraId, UNUSED_PREFIX);
    if (name) {
      this.#logger.warn(`Moved files left by an earlier camera to ${getPath(name)}`, {
        "sproot.camera.id": cameraId,
      });
    }
  }

  /** Tries every directory, then throws if any of them failed. */
  async runAsync(cameraIds: number[], now: Date = new Date()): Promise<void> {
    if (!fs.existsSync(IMAGE_DIRECTORY)) {
      return;
    }

    const cameraDirectories = new Set(cameraIds.map(String));
    const entries = await fs.promises.readdir(IMAGE_DIRECTORY, { withFileTypes: true });
    const failures: unknown[] = [];
    for (const { name } of entries.filter((entry) => entry.isDirectory())) {
      try {
        if (cameraDirectories.has(name)) {
          await fs.promises.rm(path.join(getPath(name), UNUSED_SINCE_FILE), { force: true });
        } else if (name.startsWith(DELETED_PREFIX)) {
          await this.#removeAsync(name);
        } else if (name.startsWith(UNUSED_PREFIX) || CAMERA_DIRECTORY.test(name)) {
          await this.#removeIfExpiredAsync(name, now);
        }
      } catch (err) {
        failures.push(err);
        this.#logFailure(name, err);
      }
    }

    if (failures.length > 0) {
      throw new AggregateError(failures, "Failed to clean up some camera files");
    }
  }

  async #removeIfExpiredAsync(name: string, now: Date): Promise<void> {
    const markerPath = path.join(getPath(name), UNUSED_SINCE_FILE);
    const unusedSince = await readDateAsync(markerPath);
    if (unusedSince === null) {
      await fs.promises.writeFile(markerPath, now.toISOString());
      this.#logger.warn(
        `No camera uses ${getPath(name)}. It will be removed in ${UNUSED_RETENTION_DAYS} days.`,
      );
      return;
    }

    if (now.getTime() - unusedSince.getTime() >= UNUSED_RETENTION_DAYS * MILLISECONDS_PER_DAY) {
      await this.#removeAsync(name);
    }
  }

  /** Returns the new name, or null when the camera has no files. */
  async #renameAsync(cameraId: number, prefix: string): Promise<string | null> {
    const directory = getCameraImageDirectory(cameraId);
    if (!fs.existsSync(directory)) {
      return null;
    }
    const name = `${prefix}${cameraId}-${Date.now()}`;
    await fs.promises.rename(directory, getPath(name));
    return name;
  }

  async #removeAsync(name: string): Promise<void> {
    if (this.#removing.has(name)) {
      return;
    }
    this.#removing.add(name);
    try {
      await fs.promises.rm(getPath(name), { recursive: true, force: true });
      this.#logger.info(`Removed camera files in ${getPath(name)}`);
    } finally {
      this.#removing.delete(name);
    }
  }

  #logFailure(name: string, err: unknown): void {
    this.#logger.error(`Failed to clean up camera files in ${getPath(name)}`, { err });
  }
}

function getPath(name: string): string {
  return path.join(IMAGE_DIRECTORY, name);
}

/** Returns null when the file is missing or does not hold a date. */
async function readDateAsync(filePath: string): Promise<Date | null> {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const date = new Date(await fs.promises.readFile(filePath, "utf8"));
  return Number.isNaN(date.getTime()) ? null : date;
}

export default CameraFileCleanup;
