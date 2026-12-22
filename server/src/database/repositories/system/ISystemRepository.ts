import * as winston from "winston";

/** Run counts of a TimescaleDB background job since its stats were last reset. */
export type DatabaseJobRuns = {
  id: number;
  name: string;
  hypertable: string | null;
  successes: number;
  failures: number;
};

/** Connections and work of the Postgres instance. Totals count from when its stats were last reset. */
export type PostgresActivity = {
  startedAt: Date;
  connectionLimit: number;
  /** Connections from clients by state, without the one that asks. */
  connections: { active: number; idle: number; idleInTransaction: number };
  waitingForLock: number;
  longestTransactionSeconds: number;
  commits: number;
  rollbacks: number;
  rowsInserted: number;
  rowsUpdated: number;
  rowsDeleted: number;
  blocksFromCache: number;
  blocksFromDisk: number;
  temporaryFileBytes: number;
  deadlocks: number;
};

/** Bytes Postgres has read and written for one kind of object, such as "relation" or "wal". */
export type PostgresIo = { object: string; readBytes: number; writtenBytes: number };

export type PostgresMemory = { privateBytes: number; sharedBytes: number; fileBytes: number };

export type PostgresCpu = { userSeconds: number; systemSeconds: number };

export type TableSize = { table: string; sizeBytes: number };

export interface ISystemRepository {
  getDatabaseSizeAsync(): Promise<number>;
  getDatabaseJobRunsAsync(): Promise<DatabaseJobRuns[]>;
  getPostgresActivityAsync(): Promise<PostgresActivity>;
  /** Empty before Postgres 16, which does not report it. */
  getPostgresIoAsync(): Promise<PostgresIo[]>;
  /** Null when the database user may not read files on the database server. */
  getPostgresMemoryAsync(): Promise<PostgresMemory | null>;
  /** Null when Postgres does not run in a container, or its user may not read files there. */
  getPostgresCpuAsync(): Promise<PostgresCpu | null>;
  /** Sizes of the hypertables and continuous aggregates, with all other tables as "other". */
  getTableSizesAsync(): Promise<TableSize[]>;
  backupDatabaseAsync(
    host: string,
    port: number,
    user: string,
    password: string,
    outputFile: string,
    logger: winston.Logger,
  ): Promise<void>;

  validateBackupArchiveAsync(inputFile: string, logger: winston.Logger): Promise<void>;

  swapRestoreDatabaseAsync(
    host: string,
    port: number,
    user: string,
    password: string,
    inputFile: string,
    logger: winston.Logger,
  ): Promise<void>;

  deleteOldDatabaseAsync(logger: winston.Logger): Promise<void>;

  refreshAllAggregateTablesAsync(logger: winston.Logger): Promise<void>;
}
