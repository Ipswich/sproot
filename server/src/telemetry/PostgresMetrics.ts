import { BatchObservableResult, metrics } from "@opentelemetry/api";
import type {
  PostgresActivity,
  PostgresCpu,
  PostgresIo,
  PostgresMemory,
  TableSize,
} from "../database/repositories/system/ISystemRepository";
import { SPROOT_SCOPE_NAME } from "./Spans";

export const POSTGRES_UP_METRIC = "sproot.postgres.up";
export const POSTGRES_START_TIME_METRIC = "sproot.postgres.start_time";
export const POSTGRES_CONNECTIONS_METRIC = "sproot.postgres.connections";
export const POSTGRES_CONNECTION_LIMIT_METRIC = "sproot.postgres.connection.limit";
export const POSTGRES_LOCK_WAITS_METRIC = "sproot.postgres.lock.waits";
export const POSTGRES_LONGEST_TRANSACTION_METRIC = "sproot.postgres.transaction.longest_duration";
export const POSTGRES_TRANSACTIONS_METRIC = "sproot.postgres.transactions";
export const POSTGRES_ROWS_METRIC = "sproot.postgres.rows";
export const POSTGRES_BLOCK_READS_METRIC = "sproot.postgres.block.reads";
export const POSTGRES_TEMPORARY_FILE_SIZE_METRIC = "sproot.postgres.temporary_file.size";
export const POSTGRES_DEADLOCKS_METRIC = "sproot.postgres.deadlocks";
export const POSTGRES_IO_METRIC = "sproot.postgres.io";
export const POSTGRES_MEMORY_METRIC = "sproot.postgres.memory.usage";
export const POSTGRES_CPU_TIME_METRIC = "sproot.postgres.cpu.time";
export const POSTGRES_TABLE_SIZE_METRIC = "sproot.postgres.table.size";

export type PostgresSource = {
  getPostgresActivityAsync(): Promise<PostgresActivity>;
  getPostgresIoAsync(): Promise<PostgresIo[]>;
  getPostgresMemoryAsync(): Promise<PostgresMemory | null>;
  getPostgresCpuAsync(): Promise<PostgresCpu | null>;
  getTableSizesAsync(): Promise<TableSize[]>;
};

async function valueOrNullAsync<T>(value: Promise<T>): Promise<T | null> {
  try {
    return await value;
  } catch {
    return null;
  }
}

/**
 * Observes what Postgres reports about itself each time metrics are collected. Returns a function
 * that stops observing. When Postgres does not answer, only that is observed. An observable keeps
 * exporting its last value, so the other metrics then stay as they were.
 */
export function observePostgres(source: PostgresSource): () => void {
  const meter = metrics.getMeter(SPROOT_SCOPE_NAME);
  // Has no unit because Prometheus appends "_ratio" to the name of a gauge whose unit is "1".
  const up = meter.createObservableGauge(POSTGRES_UP_METRIC, {
    description: "Whether Postgres answered the server: 1 if it did, 0 if not.",
  });
  const startTime = meter.createObservableGauge(POSTGRES_START_TIME_METRIC, {
    description: "When Postgres last started, as a Unix timestamp.",
    unit: "s",
  });
  const connections = meter.createObservableUpDownCounter(POSTGRES_CONNECTIONS_METRIC, {
    description: "Client connections to Postgres, by state.",
    unit: "{connection}",
  });
  const connectionLimit = meter.createObservableGauge(POSTGRES_CONNECTION_LIMIT_METRIC, {
    description: "Connections Postgres accepts at once.",
    unit: "{connection}",
  });
  const lockWaits = meter.createObservableUpDownCounter(POSTGRES_LOCK_WAITS_METRIC, {
    description: "Client connections waiting for a lock.",
    unit: "{connection}",
  });
  const longestTransaction = meter.createObservableGauge(POSTGRES_LONGEST_TRANSACTION_METRIC, {
    description: "How long the oldest open transaction has been open.",
    unit: "s",
  });
  const transactions = meter.createObservableCounter(POSTGRES_TRANSACTIONS_METRIC, {
    description: "Transactions finished in the Sproot database, by outcome.",
    unit: "{transaction}",
  });
  const rows = meter.createObservableCounter(POSTGRES_ROWS_METRIC, {
    description: "Rows changed in the Sproot database, by operation.",
    unit: "{row}",
  });
  const blockReads = meter.createObservableCounter(POSTGRES_BLOCK_READS_METRIC, {
    description: "Blocks read in the Sproot database, by whether Postgres's cache had them.",
    unit: "{block}",
  });
  const temporaryFileSize = meter.createObservableCounter(POSTGRES_TEMPORARY_FILE_SIZE_METRIC, {
    description: "Data queries wrote to temporary files because it did not fit in memory.",
    unit: "By",
  });
  const deadlocks = meter.createObservableCounter(POSTGRES_DEADLOCKS_METRIC, {
    description: "Deadlocks in the Sproot database.",
    unit: "{deadlock}",
  });
  const io = meter.createObservableCounter(POSTGRES_IO_METRIC, {
    description: "Data Postgres read from and wrote to its files, by kind of file.",
    unit: "By",
  });
  const memory = meter.createObservableUpDownCounter(POSTGRES_MEMORY_METRIC, {
    description: "Memory Postgres's processes use, by type.",
    unit: "By",
  });
  const cpuTime = meter.createObservableCounter(POSTGRES_CPU_TIME_METRIC, {
    description: "CPU time used by Postgres's container.",
    unit: "s",
  });
  const tableSize = meter.createObservableGauge(POSTGRES_TABLE_SIZE_METRIC, {
    description: "Size of each history table and its indexes, with all other tables as one.",
    unit: "By",
  });

  const observables = [
    up,
    startTime,
    connections,
    connectionLimit,
    lockWaits,
    longestTransaction,
    transactions,
    rows,
    blockReads,
    temporaryFileSize,
    deadlocks,
    io,
    memory,
    cpuTime,
    tableSize,
  ];

  const observeActivity = (result: BatchObservableResult, activity: PostgresActivity) => {
    result.observe(startTime, activity.startedAt.getTime() / 1000);
    result.observe(connectionLimit, activity.connectionLimit);
    result.observe(lockWaits, activity.waitingForLock);
    result.observe(longestTransaction, activity.longestTransactionSeconds);
    result.observe(temporaryFileSize, activity.temporaryFileBytes);
    result.observe(deadlocks, activity.deadlocks);
    const connectionStates = {
      active: activity.connections.active,
      idle: activity.connections.idle,
      idle_in_transaction: activity.connections.idleInTransaction,
    };
    for (const [state, count] of Object.entries(connectionStates)) {
      result.observe(connections, count, { "sproot.postgres.connection.state": state });
    }
    const outcomes = { commit: activity.commits, rollback: activity.rollbacks };
    for (const [outcome, count] of Object.entries(outcomes)) {
      result.observe(transactions, count, { "sproot.postgres.transaction.outcome": outcome });
    }
    const operations = {
      insert: activity.rowsInserted,
      update: activity.rowsUpdated,
      delete: activity.rowsDeleted,
    };
    for (const [operation, count] of Object.entries(operations)) {
      result.observe(rows, count, { "sproot.postgres.row.operation": operation });
    }
    const blockSources = { cache: activity.blocksFromCache, disk: activity.blocksFromDisk };
    for (const [blockSource, count] of Object.entries(blockSources)) {
      result.observe(blockReads, count, { "sproot.postgres.block.source": blockSource });
    }
  };

  // One query at a time, so that collecting metrics holds a single pool connection.
  const callback = async (result: BatchObservableResult) => {
    const activity = await valueOrNullAsync(source.getPostgresActivityAsync());
    result.observe(up, activity == null ? 0 : 1);
    if (activity == null) {
      return;
    }
    observeActivity(result, activity);
    for (const files of (await valueOrNullAsync(source.getPostgresIoAsync())) ?? []) {
      const object = { "sproot.postgres.io.object": files.object };
      result.observe(io, files.readBytes, { ...object, "sproot.postgres.io.direction": "read" });
      result.observe(io, files.writtenBytes, {
        ...object,
        "sproot.postgres.io.direction": "write",
      });
    }
    const memoryUsage = await valueOrNullAsync(source.getPostgresMemoryAsync());
    if (memoryUsage != null) {
      const types = {
        private: memoryUsage.privateBytes,
        shared: memoryUsage.sharedBytes,
        file: memoryUsage.fileBytes,
      };
      for (const [type, bytes] of Object.entries(types)) {
        result.observe(memory, bytes, { "sproot.postgres.memory.type": type });
      }
    }
    const cpu = await valueOrNullAsync(source.getPostgresCpuAsync());
    if (cpu != null) {
      result.observe(cpuTime, cpu.userSeconds, { "cpu.mode": "user" });
      result.observe(cpuTime, cpu.systemSeconds, { "cpu.mode": "system" });
    }
    for (const { table, sizeBytes } of (await valueOrNullAsync(source.getTableSizesAsync())) ??
      []) {
      result.observe(tableSize, sizeBytes, { "sproot.database.table": table });
    }
  };

  meter.addBatchObservableCallback(callback, observables);
  return () => meter.removeBatchObservableCallback(callback, observables);
}
