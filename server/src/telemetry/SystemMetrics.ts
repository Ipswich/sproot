import { BatchObservableResult, metrics, ObservableResult } from "@opentelemetry/api";
import { CONNECTION_STATES, ConnectionState } from "@sproot/common/esp32/ConnectionStatus";
import type { DatabaseJobRuns } from "../database/repositories/system/ISystemRepository";
import { OUTCOME_ATTRIBUTE } from "./Metrics";
import { SPROOT_SCOPE_NAME } from "./Spans";

export const DATABASE_SIZE_METRIC = "sproot.database.size";
export const DATABASE_JOB_RUNS_METRIC = "sproot.database.job.runs";
export const FILESYSTEM_USAGE_METRIC = "system.filesystem.usage";
export const DB_CONNECTION_COUNT_METRIC = "db.client.connection.count";
export const DB_CONNECTION_PENDING_REQUESTS_METRIC = "db.client.connection.pending_requests";
export const DB_CONNECTION_PENDING_CREATES_METRIC = "sproot.db.client.connection.pending_creates";
export const TIMELAPSE_IMAGES_METRIC = "sproot.timelapse.images";
export const TIMELAPSE_SIZE_METRIC = "sproot.timelapse.size";
export const BACKUP_SIZE_METRIC = "sproot.backup.size";
export const BACKUP_LAST_SUCCESS_TIME_METRIC = "sproot.backup.last_success.time";
export const BACKUP_GENERATION_DURATION_METRIC = "sproot.backup.generation.duration";
export const SUBCONTROLLER_CONNECTION_STATE_METRIC = "sproot.subcontroller.connection.state";
export const SUBCONTROLLER_FIRMWARE_METRIC = "sproot.subcontroller.firmware";

export const DB_CONNECTION_POOL_NAME = "knex";

export type FilesystemUsage = {
  mountpoint: string;
  usedBytes: number;
  freeBytes: number;
  reservedBytes: number;
};

/** System health values that are not already runtime metrics. */
export type SystemStatusSource = {
  getDatabaseSizeBytesAsync(): Promise<number>;
  getDatabaseJobRunsAsync(): Promise<DatabaseJobRuns[]>;
  getFilesystemUsageAsync(): Promise<FilesystemUsage>;
  getConnectionPool(): {
    used: number;
    free: number;
    pendingAcquires: number;
    pendingCreates: number;
  };
  getTimelapseImageCount(): number;
  getTimelapseImageBytes(): number;
  getLatestBackupAsync(): Promise<{ sizeBytes: number; completedAt: Date } | null>;
  getLastBackupGenerationSeconds(): number | null;
};

/**
 * Observes the system status each time metrics are collected. Returns a function that stops
 * observing. A value that fails to load is left out of that collection; the others are still sent.
 */
export function observeSystemStatus(source: SystemStatusSource): () => void {
  const meter = metrics.getMeter(SPROOT_SCOPE_NAME);
  const databaseSize = meter.createObservableGauge(DATABASE_SIZE_METRIC, {
    description: "Size of the Sproot database.",
    unit: "By",
  });
  const connectionCount = meter.createObservableUpDownCounter(DB_CONNECTION_COUNT_METRIC, {
    description: "Database connections in the pool, by state.",
    unit: "{connection}",
  });
  const pendingRequests = meter.createObservableUpDownCounter(
    DB_CONNECTION_PENDING_REQUESTS_METRIC,
    {
      description: "Requests waiting for a database connection from the pool.",
      unit: "{request}",
    },
  );
  const pendingCreates = meter.createObservableUpDownCounter(DB_CONNECTION_PENDING_CREATES_METRIC, {
    description: "Database connections the pool is opening.",
    unit: "{connection}",
  });
  const databaseJobRuns = meter.createObservableCounter(DATABASE_JOB_RUNS_METRIC, {
    description: "Runs of each TimescaleDB background job, by outcome.",
    unit: "{run}",
  });
  const filesystemUsage = meter.createObservableUpDownCounter(FILESYSTEM_USAGE_METRIC, {
    description: "Space on the filesystem Sproot stores its data on, by state.",
    unit: "By",
  });
  const timelapseImages = meter.createObservableGauge(TIMELAPSE_IMAGES_METRIC, {
    description: "Images kept for timelapses, across all cameras.",
    unit: "{image}",
  });
  const timelapseSize = meter.createObservableGauge(TIMELAPSE_SIZE_METRIC, {
    description: "Size of the images kept for timelapses, across all cameras.",
    unit: "By",
  });
  const backupSize = meter.createObservableGauge(BACKUP_SIZE_METRIC, {
    description: "Size of the newest backup.",
    unit: "By",
  });
  const backupLastSuccessTime = meter.createObservableGauge(BACKUP_LAST_SUCCESS_TIME_METRIC, {
    description: "When the newest backup was completed, as a Unix timestamp.",
    unit: "s",
  });
  const backupGenerationDuration = meter.createObservableGauge(BACKUP_GENERATION_DURATION_METRIC, {
    description: "Time the most recent successful backup took to generate.",
    unit: "s",
  });

  const observables = [
    databaseSize,
    connectionCount,
    pendingRequests,
    pendingCreates,
    timelapseImages,
    timelapseSize,
    backupSize,
    backupLastSuccessTime,
    backupGenerationDuration,
    databaseJobRuns,
    filesystemUsage,
  ];
  const callback = async (result: BatchObservableResult) => {
    const pool = { "db.client.connection.pool.name": DB_CONNECTION_POOL_NAME };
    const connections = source.getConnectionPool();
    result.observe(connectionCount, connections.used, {
      ...pool,
      "db.client.connection.state": "used",
    });
    result.observe(connectionCount, connections.free, {
      ...pool,
      "db.client.connection.state": "idle",
    });
    result.observe(pendingRequests, connections.pendingAcquires, pool);
    result.observe(pendingCreates, connections.pendingCreates, pool);

    result.observe(timelapseImages, source.getTimelapseImageCount());
    result.observe(timelapseSize, source.getTimelapseImageBytes());
    const backupSeconds = source.getLastBackupGenerationSeconds();
    if (backupSeconds != null) {
      result.observe(backupGenerationDuration, backupSeconds);
    }

    const [databaseBytes, jobRuns, filesystem, latestBackup] = await Promise.allSettled([
      source.getDatabaseSizeBytesAsync(),
      source.getDatabaseJobRunsAsync(),
      source.getFilesystemUsageAsync(),
      source.getLatestBackupAsync(),
    ]);
    if (databaseBytes.status === "fulfilled") {
      result.observe(databaseSize, databaseBytes.value);
    }
    if (latestBackup.status === "fulfilled" && latestBackup.value != null) {
      result.observe(backupSize, latestBackup.value.sizeBytes);
      result.observe(backupLastSuccessTime, latestBackup.value.completedAt.getTime() / 1000);
    }
    if (jobRuns.status === "fulfilled") {
      for (const job of jobRuns.value) {
        const attributes = {
          "sproot.database.job.id": job.id,
          "sproot.database.job.name": job.name,
          ...(job.hypertable ? { "sproot.database.job.hypertable": job.hypertable } : {}),
        };
        result.observe(databaseJobRuns, job.successes, {
          ...attributes,
          [OUTCOME_ATTRIBUTE]: "success",
        });
        result.observe(databaseJobRuns, job.failures, {
          ...attributes,
          [OUTCOME_ATTRIBUTE]: "failure",
        });
      }
    }
    if (filesystem.status === "fulfilled") {
      const { mountpoint, usedBytes, freeBytes, reservedBytes } = filesystem.value;
      const states = { used: usedBytes, free: freeBytes, reserved: reservedBytes };
      for (const [state, bytes] of Object.entries(states)) {
        result.observe(filesystemUsage, bytes, {
          "system.filesystem.mountpoint": mountpoint,
          "system.filesystem.state": state,
        });
      }
    }
  };

  meter.addBatchObservableCallback(callback, observables);
  return () => meter.removeBatchObservableCallback(callback, observables);
}

/**
 * Observes the connection state of each ESP32 subcontroller each time metrics are collected. Every
 * state is reported, as 1 for the current one and 0 for the rest, so a series never keeps a state
 * the connection has left. A subcontroller that is gone reports 0 for every state, since an
 * observable keeps exporting each series it has seen. Returns a function that stops observing.
 */
export function observeSubcontrollerConnections(
  getStates: () => Iterable<[subcontrollerId: number, state: ConnectionState]>,
): () => void {
  const meter = metrics.getMeter(SPROOT_SCOPE_NAME);
  const connectionState = meter.createObservableGauge(SUBCONTROLLER_CONNECTION_STATE_METRIC, {
    description: "Whether Sproot's connection to an ESP32 subcontroller is in each state.",
    unit: "{subcontroller}",
  });
  const reported = new Set<number>();
  const callback = (result: ObservableResult) => {
    const current = new Map(getStates());
    for (const subcontrollerId of current.keys()) {
      reported.add(subcontrollerId);
    }
    for (const subcontrollerId of reported) {
      for (const state of CONNECTION_STATES) {
        result.observe(state === current.get(subcontrollerId) ? 1 : 0, {
          "sproot.subcontroller.id": subcontrollerId,
          "sproot.subcontroller.connection.state": state,
        });
      }
    }
  };
  connectionState.addCallback(callback);
  return () => connectionState.removeCallback(callback);
}

/**
 * Remembers every text value each id has had, so that a gauge can report a value an id no longer
 * has as 0. An observable keeps exporting each series it has seen.
 */
export class CurrentValueSeries {
  readonly #seen = new Map<number, Set<string>>();

  update(
    entries: Iterable<[id: number, value: string | null]>,
  ): { id: number; value: string; isCurrent: boolean }[] {
    const current = new Map(entries);
    for (const [id, value] of current) {
      if (value != null) {
        this.#seen.set(id, (this.#seen.get(id) ?? new Set()).add(value));
      }
    }
    return [...this.#seen].flatMap(([id, values]) =>
      [...values].map((value) => ({ id, value, isCurrent: current.get(id) === value })),
    );
  }
}

/**
 * Observes the firmware version of each ESP32 subcontroller each time metrics are collected, as 1
 * for the version it runs now. A version it ran before, or any version of a subcontroller that is
 * gone, is reported as 0 from then on. Returns a function that stops observing.
 */
export function observeSubcontrollerFirmware(
  getVersions: () => Iterable<[subcontrollerId: number, version: string | null]>,
): () => void {
  const meter = metrics.getMeter(SPROOT_SCOPE_NAME);
  const firmware = meter.createObservableGauge(SUBCONTROLLER_FIRMWARE_METRIC, {
    description: "The firmware version an ESP32 subcontroller runs: 1 for its current version.",
    unit: "{subcontroller}",
  });
  const series = new CurrentValueSeries();
  const callback = (result: ObservableResult) => {
    for (const { id, value, isCurrent } of series.update(getVersions())) {
      result.observe(isCurrent ? 1 : 0, {
        "sproot.subcontroller.id": id,
        "sproot.esp32.firmware.version": value,
      });
    }
  };
  firmware.addCallback(callback);
  return () => firmware.removeCallback(callback);
}
