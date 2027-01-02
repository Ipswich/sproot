import os from "os";
import { statfs } from "fs";
import { ISystemRepository } from "../database/repositories/system/ISystemRepository";
import { promisify } from "util";
import { Backups } from "./Backups";
import { CameraManager } from "../camera/CameraManager";
import { Knex } from "knex";
import { Pool as TarnPool } from "tarn";
import { observeChildProcessMemory } from "../telemetry/ChildProcesses";
import { observePostgres } from "../telemetry/PostgresMetrics";
import { FilesystemUsage, observeSystemStatus } from "../telemetry/SystemMetrics";

const statfsAsync = promisify(statfs);
const BYTES_PER_MEBIBYTE = 1024 * 1024;
const DATA_MOUNTPOINT = "/";

/** Sizes and memory are in MiB, and the uptime is in seconds. */
export type SystemStatus = {
  system: {
    totalDiskSize: number;
    freeDiskSize: number;
  };
  process: {
    uptime: number;
    memoryUsage: number;
    heapUsage: number;
    /** From 0 to 100, as a share of all cores. */
    cpuUsage: number;
  };
  database: {
    size: number;
    connectionsUsed: number;
    connectionsFree: number;
    pendingAcquires: number;
    pendingCreates: number;
  };
  timelapse: {
    imageCount: number;
    directorySize: number;
  };
};

/** Thrown when the part of the status that comes from the database could not be read. */
export class DatabaseStatusError extends Error {
  constructor(cause: unknown) {
    super((cause as Error).message, { cause });
  }
}

async function getFilesystemUsageAsync(mountpoint: string): Promise<FilesystemUsage> {
  const stats = await statfsAsync(mountpoint);
  return {
    mountpoint,
    usedBytes: (stats.blocks - stats.bfree) * stats.bsize,
    freeBytes: stats.bavail * stats.bsize,
    reservedBytes: (stats.bfree - stats.bavail) * stats.bsize,
  };
}

export class SystemStatusMonitor implements Disposable {
  #cpuMonitor: CpuMonitor = new CpuMonitor(1000, 5);
  #cameraManager: CameraManager;
  #systemRepository: ISystemRepository;
  #knexConnection: Knex;
  #stopObservingMetrics: () => void;

  constructor(
    cameraManager: CameraManager,
    systemRepository: ISystemRepository,
    knexConnection: Knex,
  ) {
    this.#cameraManager = cameraManager;
    this.#systemRepository = systemRepository;
    this.#knexConnection = knexConnection;
    const stopObservingChildProcesses = observeChildProcessMemory();
    const stopObservingStatus = observeSystemStatus({
      getDatabaseSizeBytesAsync: async () =>
        (await systemRepository.getDatabaseSizeAsync()) * BYTES_PER_MEBIBYTE,
      getDatabaseJobRunsAsync: () => systemRepository.getDatabaseJobRunsAsync(),
      getFilesystemUsageAsync: () => getFilesystemUsageAsync(DATA_MOUNTPOINT),
      getConnectionPool: () => {
        const pool = this.#getPool();
        return {
          used: pool.numUsed(),
          free: pool.numFree(),
          pendingAcquires: pool.numPendingAcquires(),
          pendingCreates: pool.numPendingCreates(),
        };
      },
      getTimelapseImageCount: () => cameraManager.getTimelapseImageCount(),
      getTimelapseImageBytes: () => cameraManager.getTimelapseImageBytes(),
      getLatestBackupAsync: () => Backups.getLatestAsync(),
      getLastBackupGenerationSeconds: () => Backups.lastGenerationSeconds,
    });
    const stopObservingPostgres = observePostgres(systemRepository);
    this.#stopObservingMetrics = () => {
      stopObservingPostgres();
      stopObservingChildProcesses();
      stopObservingStatus();
    };
  }

  #getPool(): TarnPool<unknown> {
    return (this.#knexConnection.client as Knex.Client).pool! as TarnPool<unknown>;
  }

  /** Throws `DatabaseStatusError` when the database is what failed. */
  async getStatusAsync(): Promise<SystemStatus> {
    const fileStats = await statfsAsync(DATA_MOUNTPOINT);
    const pool = this.#getPool();
    return {
      system: {
        totalDiskSize: (fileStats.blocks * fileStats.bsize) / 1024 / 1024,
        freeDiskSize: (fileStats.bavail * fileStats.bsize) / 1024 / 1024,
      },
      process: {
        uptime: process.uptime(),
        memoryUsage: process.memoryUsage().rss / 1024 / 1024,
        heapUsage: process.memoryUsage().heapUsed / 1024 / 1024,
        cpuUsage: this.#cpuMonitor.getAverageUsage(),
      },
      database: {
        size: await this.#getDatabaseSizeAsync(),
        connectionsUsed: pool.numUsed(),
        connectionsFree: pool.numFree(),
        pendingAcquires: pool.numPendingAcquires(),
        pendingCreates: pool.numPendingCreates(),
      },
      timelapse: {
        imageCount: this.#cameraManager.getTimelapseImageCount(),
        directorySize: this.#cameraManager.getTimelapseImageBytes() / BYTES_PER_MEBIBYTE,
      },
    };
  }

  async #getDatabaseSizeAsync(): Promise<number> {
    try {
      return await this.#systemRepository.getDatabaseSizeAsync();
    } catch (err) {
      throw new DatabaseStatusError(err);
    }
  }

  [Symbol.dispose]() {
    this.#stopObservingMetrics();
    this.#cpuMonitor[Symbol.dispose]();
  }
}

class CpuMonitor {
  #timeout: NodeJS.Timeout | null = null;
  #sampleIntervalMs: number;
  #historySize: number;
  #usageHistory: number[] = [];
  #previousTimes: { idle: number; total: number };

  constructor(sampleIntervalMs = 1000, historySeconds = 5) {
    this.#sampleIntervalMs = sampleIntervalMs;
    this.#historySize = Math.ceil((historySeconds * 1000) / sampleIntervalMs);
    this.#usageHistory = [];
    this.#previousTimes = this.#getCpuTimes();

    this.#startSampling();
  }

  getAverageUsage() {
    if (this.#usageHistory.length === 0) return 0;
    const sum = this.#usageHistory.reduce((a, b) => a + b, 0);
    return sum / this.#usageHistory.length;
  }

  /**
   * CPU time of this process since it started, in milliseconds. `total` is what all cores had to
   * give, and `idle` the part this process did not use.
   */
  #getCpuTimes() {
    const cpuUsage = process.cpuUsage();
    const userMs = cpuUsage.user / 1000;
    const systemMs = cpuUsage.system / 1000;
    const totalProcessMs = userMs + systemMs;

    const uptimeMs = process.uptime() * 1000;

    const numCpus = os.cpus().length;

    const totalAvailableMs = uptimeMs * numCpus;

    const usagePercent = totalAvailableMs > 0 ? (totalProcessMs / totalAvailableMs) * 100 : 0;

    return {
      idle: totalAvailableMs - totalProcessMs,
      total: totalAvailableMs,
      usagePercent,
    };
  }

  #startSampling() {
    this.#timeout = setInterval(() => {
      const currentTimes = this.#getCpuTimes();
      const idleDiff = currentTimes.idle - this.#previousTimes.idle;
      const totalDiff = currentTimes.total - this.#previousTimes.total;

      const usagePercent = totalDiff > 0 ? 100 - (idleDiff / totalDiff) * 100 : 0;

      this.#usageHistory.push(usagePercent);
      if (this.#usageHistory.length > this.#historySize) {
        this.#usageHistory.shift();
      }

      this.#previousTimes = currentTimes;
    }, this.#sampleIntervalMs);
  }

  [Symbol.dispose]() {
    if (this.#timeout) {
      clearInterval(this.#timeout);
      this.#timeout = null;
    }
  }
}
