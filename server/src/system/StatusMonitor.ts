import os from "os";
import { statfs } from "fs";
import { ISystemRepository } from "../database/repositories/system/ISystemRepository";
import { promisify } from "util";
import { SystemStatus } from "@sproot/common/system/SystemStatus";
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
        size: await this.#systemRepository.getDatabaseSizeAsync(),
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

  #getCpuTimes() {
    // Get CPU usage for just this process and its children
    // process.cpuUsage() returns user/system microseconds for this process
    // We need to convert to milliseconds and estimate percent usage

    const cpuUsage = process.cpuUsage();
    const userMs = cpuUsage.user / 1000;
    const systemMs = cpuUsage.system / 1000;
    const totalProcessMs = userMs + systemMs;

    // Get elapsed time since process started
    const uptimeMs = process.uptime() * 1000;

    // Get number of CPUs
    const numCpus = os.cpus().length;

    // Total available CPU time (ms) for all cores
    const totalAvailableMs = uptimeMs * numCpus;

    // Usage percent for this process and its children
    const usagePercent = totalAvailableMs > 0 ? (totalProcessMs / totalAvailableMs) * 100 : 0;

    // For compatibility with previous code, return "idle" and "total"
    // Here, "idle" is the unused portion, "total" is totalAvailableMs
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
