import { ISystemRepository } from "../database/repositories/system/ISystemRepository";
import { BACKUP_DIRECTORY } from "../utils/Constants";
import { createTimeStampSuffix } from "../utils/Files";
import { createReadStream, promises as fsPromises } from "fs";
import winston from "winston";
import path from "node:path";
import { ReadStream } from "node:fs";
import { validateDuration } from "../utils/DurationValidation";

const BACKUP_SUFFIX = ".sproot";

export class Backups {
  static #generationStartTime: number | null = null;
  static #lastGenerationSeconds: number | null = null;

  public static get isGeneratingBackup(): boolean {
    return this.#generationStartTime !== null;
  }

  /** How long the last successful backup took, or null before the first one since startup. */
  public static get lastGenerationSeconds(): number | null {
    return this.#lastGenerationSeconds;
  }

  static async createAsync(
    systemRepository: ISystemRepository,
    logger: winston.Logger,
  ): Promise<void> {
    try {
      if (!this.#generationStartTime) {
        const backupFilePath = `${BACKUP_DIRECTORY}/sproot-backup-${createTimeStampSuffix(new Date())}.sproot`;
        this.#generationStartTime = Date.now();
        logger.info(`Creating backup at ${backupFilePath}...`);
        await fsPromises.mkdir(BACKUP_DIRECTORY, { recursive: true });
        await systemRepository.backupDatabaseAsync(
          process.env["DATABASE_HOST"]!,
          parseInt(process.env["DATABASE_PORT"]!),
          process.env["DATABASE_USER"]!,
          process.env["DATABASE_PASSWORD"]!,
          backupFilePath,
          logger,
        );
        this.#lastGenerationSeconds = (Date.now() - this.#generationStartTime) / 1000;
        this.#generationStartTime = null;
      }
    } catch (error) {
      this.#generationStartTime = null;
      logger.error("Failed to create backup", { err: error });
      throw error;
    }
  }

  static async restoreAsync(
    backupPath: string,
    systemRepository: ISystemRepository,
    logger: winston.Logger,
  ): Promise<boolean> {
    try {
      await systemRepository.swapRestoreDatabaseAsync(
        process.env["DATABASE_HOST"]!,
        parseInt(process.env["DATABASE_PORT"]!),
        process.env["DATABASE_USER"]!,
        process.env["DATABASE_PASSWORD"]!,
        backupPath,
        logger,
      );
      return true;
    } catch (error) {
      logger.error("Failed to restore from backup", {
        "sproot.backup.file": backupPath,
        err: error,
      });
      return false;
    }
  }

  static async getByFileNameAsync(
    fileName: string,
    logger: winston.Logger,
    directory: string = BACKUP_DIRECTORY,
  ): Promise<{ stream: ReadStream; size: number; name: string } | null> {
    const path = `${directory}/${fileName}.sproot`;
    try {
      await fsPromises.access(path);
      return {
        stream: createReadStream(path),
        size: (await fsPromises.stat(path)).size,
        name: `${fileName}.sproot`,
      };
    } catch (error) {
      logger.error("Failed to get backup file", { "sproot.backup.file": fileName, err: error });
      return null;
    }
  }

  static async getCompletedFileNamesAsync(directory: string = BACKUP_DIRECTORY): Promise<string[]> {
    const files = await this.#getCompletedFilesAsync(directory);
    return files.map((file) => path.basename(file.name, BACKUP_SUFFIX));
  }

  /** The size and completion time of the newest backup on disk, or null when there is none. */
  static async getLatestAsync(
    directory: string = BACKUP_DIRECTORY,
  ): Promise<{ sizeBytes: number; completedAt: Date } | null> {
    const latest = (await this.#getCompletedFilesAsync(directory))[0];
    return latest ? { sizeBytes: latest.stats.size, completedAt: latest.stats.mtime } : null;
  }

  /** Completed backups, newest first. None when the directory does not exist. */
  static async #getCompletedFilesAsync(directory: string) {
    const names = (await nullWhenMissingAsync(fsPromises.readdir(directory))) ?? [];
    const files = await Promise.all(
      names
        .filter((name) => name.endsWith(BACKUP_SUFFIX))
        .map(async (name) => ({
          name,
          stats: await nullWhenMissingAsync(fsPromises.stat(path.join(directory, name))),
        })),
    );
    return files
      .flatMap(({ name, stats }) => (stats?.isFile() ? [{ name, stats }] : []))
      .filter(({ stats }) => stats.mtimeMs < (this.#generationStartTime ?? Infinity))
      .sort((a, b) => b.stats.mtimeMs - a.stats.mtimeMs);
  }

  static async runRetentionPolicyAsync(
    logger: winston.Logger,
    retentionDirectory: string,
    retentionDuration: string | null | undefined,
  ): Promise<void> {
    if (retentionDuration == null) {
      return;
    }

    const cutoff = resolveRetentionCutoff(retentionDuration, new Date());
    if (cutoff == null) {
      logger.warn("Skipping backup retention policy due to invalid duration", {
        "sproot.backup.retention_duration": retentionDuration,
      });
      return;
    }

    try {
      const files = await fsPromises.readdir(retentionDirectory);

      for (const file of files) {
        const filePath = path.join(retentionDirectory, file);
        const stats = await fsPromises.stat(filePath);

        if (stats.mtime.getTime() < cutoff.getTime()) {
          await fsPromises.unlink(filePath);
          logger.info(`Deleted old backup file: ${file}`);
        }
      }
    } catch (error) {
      logger.error("Failed to run backup retention policy", { err: error });
    }
  }
}

/** Resolves to null when the file or directory does not exist, such as a backup deleted meanwhile. */
async function nullWhenMissingAsync<T>(operation: Promise<T>): Promise<T | null> {
  try {
    return await operation;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

function resolveRetentionCutoff(duration: string, referenceDate: Date): Date | null {
  const validation = validateDuration(duration);
  if (!validation.valid) {
    return null;
  }

  const match = String(duration)
    .trim()
    .toLowerCase()
    .match(/^(\d+)\s+([a-zA-Z]+)$/);
  if (!match) {
    return null;
  }

  const amount = Number.parseInt(match[1]!, 10);
  const unit = match[2];
  const cutoff = new Date(referenceDate);

  switch (unit) {
    case "second":
    case "seconds":
      cutoff.setSeconds(cutoff.getSeconds() - amount);
      return cutoff;
    case "min":
    case "mins":
    case "minute":
    case "minutes":
      cutoff.setMinutes(cutoff.getMinutes() - amount);
      return cutoff;
    case "hour":
    case "hours":
      cutoff.setHours(cutoff.getHours() - amount);
      return cutoff;
    case "day":
    case "days":
      cutoff.setDate(cutoff.getDate() - amount);
      return cutoff;
    case "week":
    case "weeks":
      cutoff.setDate(cutoff.getDate() - amount * 7);
      return cutoff;
    case "month":
    case "months":
      cutoff.setMonth(cutoff.getMonth() - amount);
      return cutoff;
    case "year":
    case "years":
      cutoff.setFullYear(cutoff.getFullYear() - amount);
      return cutoff;
    default:
      return null;
  }
}
