import { BatchObservableResult, metrics, ObservableResult } from "@opentelemetry/api";
import { CONNECTION_STATES, ConnectionState } from "@sproot/common/esp32/ConnectionStatus";
import type { DatabaseJobRuns } from "../database/repositories/system/ISystemRepository";
import { SPROOT_SCOPE_NAME } from "./Streams";

export const DATABASE_SIZE_METRIC = "sproot.database.size";
export const DATABASE_JOB_RUNS_METRIC = "sproot.database.job.runs";
export const FILESYSTEM_USAGE_METRIC = "system.filesystem.usage";
export const DB_CONNECTION_COUNT_METRIC = "db.client.connection.count";
export const DB_CONNECTION_PENDING_REQUESTS_METRIC = "db.client.connection.pending_requests";
export const DB_CONNECTION_PENDING_CREATES_METRIC = "sproot.db.client.connection.pending_creates";
export const TIMELAPSE_IMAGES_METRIC = "sproot.timelapse.images";
export const TIMELAPSE_ARCHIVE_SIZE_METRIC = "sproot.timelapse.archive.size";
export const TIMELAPSE_GENERATION_DURATION_METRIC = "sproot.timelapse.generation.duration";
export const SUBCONTROLLER_CONNECTION_STATE_METRIC = "sproot.subcontroller.connection.state";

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
  getTimelapseArchiveSizeBytesAsync(): Promise<number>;
  getLastTimelapseGenerationSeconds(): number | null;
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
  const timelapseArchiveSize = meter.createObservableGauge(TIMELAPSE_ARCHIVE_SIZE_METRIC, {
    description: "Size of the timelapse archives, across all cameras.",
    unit: "By",
  });
  const timelapseGenerationDuration = meter.createObservableGauge(
    TIMELAPSE_GENERATION_DURATION_METRIC,
    {
      description: "Time the most recent timelapse archive took to generate.",
      unit: "s",
    },
  );

  const observables = [
    databaseSize,
    connectionCount,
    pendingRequests,
    pendingCreates,
    timelapseImages,
    timelapseArchiveSize,
    timelapseGenerationDuration,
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
    const generationSeconds = source.getLastTimelapseGenerationSeconds();
    if (generationSeconds != null) {
      result.observe(timelapseGenerationDuration, generationSeconds);
    }

    const [databaseBytes, archiveBytes, jobRuns, filesystem] = await Promise.allSettled([
      source.getDatabaseSizeBytesAsync(),
      source.getTimelapseArchiveSizeBytesAsync(),
      source.getDatabaseJobRunsAsync(),
      source.getFilesystemUsageAsync(),
    ]);
    if (databaseBytes.status === "fulfilled") {
      result.observe(databaseSize, databaseBytes.value);
    }
    if (archiveBytes.status === "fulfilled") {
      result.observe(timelapseArchiveSize, archiveBytes.value);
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
          "sproot.outcome": "success",
        });
        result.observe(databaseJobRuns, job.failures, {
          ...attributes,
          "sproot.outcome": "failure",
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
 * the connection has left. Returns a function that stops observing.
 */
export function observeSubcontrollerConnections(
  getStates: () => Iterable<[subcontrollerId: number, state: ConnectionState]>,
): () => void {
  const meter = metrics.getMeter(SPROOT_SCOPE_NAME);
  const connectionState = meter.createObservableGauge(SUBCONTROLLER_CONNECTION_STATE_METRIC, {
    description: "Whether Sproot's connection to an ESP32 subcontroller is in each state.",
    unit: "{subcontroller}",
  });
  const callback = (result: ObservableResult) => {
    for (const [subcontrollerId, current] of getStates()) {
      for (const state of CONNECTION_STATES) {
        result.observe(state === current ? 1 : 0, {
          "sproot.subcontroller.id": subcontrollerId,
          "sproot.subcontroller.connection.state": state,
        });
      }
    }
  };
  connectionState.addCallback(callback);
  return () => connectionState.removeCallback(callback);
}
