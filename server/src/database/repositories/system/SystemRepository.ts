import {
  OUTPUT_AGGREGATE_TABLES,
  OUTPUT_POWER_AGGREGATE_TABLES,
  SENSOR_AGGREGATE_TABLES,
} from "@sproot/common/api/v2/QueryTypes";
import type {
  DatabaseJobRuns,
  ISystemRepository,
  PostgresActivity,
  PostgresCpu,
  PostgresIo,
  PostgresMemory,
  TableSize,
} from "./ISystemRepository";
import { Knex } from "knex";
import * as winston from "winston";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import { PostgresTools, validateArchiveAsync } from "./PostgresTools";
import {
  refreshContinuousAggregateAsync,
  RefreshOptions,
} from "../../ContinuousAggregateUtilities";

const POSTGRES_18_IO_QUERY = `
  SELECT
    object,
    coalesce(sum(read_bytes), 0)::float8 AS "readBytes",
    (coalesce(sum(write_bytes), 0) + coalesce(sum(extend_bytes), 0))::float8 AS "writtenBytes"
  FROM pg_stat_io
  GROUP BY object
  ORDER BY object`;

const POSTGRES_16_IO_QUERY = `
  SELECT
    object,
    coalesce(sum(reads * op_bytes), 0)::float8 AS "readBytes",
    coalesce(sum((coalesce(writes, 0) + coalesce(extends, 0)) * op_bytes), 0)::float8
      AS "writtenBytes"
  FROM pg_stat_io
  GROUP BY object
  UNION ALL
  SELECT 'wal', 0, wal_bytes::float8 FROM pg_stat_wal
  ORDER BY 1`;

type PostgresActivityRow = {
  started_at: Date;
  connection_limit: number;
  active: number;
  idle: number;
  idle_in_transaction: number;
  waiting_for_lock: number;
  longest_transaction_seconds: number;
  commits: number;
  rollbacks: number;
  rows_inserted: number;
  rows_updated: number;
  rows_deleted: number;
  blocks_from_cache: number;
  blocks_from_disk: number;
  temporary_file_bytes: number;
  deadlocks: number;
};

export class SystemRepository extends BaseKnexRepository implements ISystemRepository {
  constructor(
    connection: Knex,
    private readonly refreshRetryOptions: Pick<RefreshOptions, "maxAttempts" | "retryDelayMs"> = {},
  ) {
    super(connection);
  }

  async getDatabaseSizeAsync(): Promise<number> {
    const result = await this.connection.raw(
      "SELECT ROUND(pg_database_size(current_database()) / 1024.0 / 1024.0, 2) AS size",
    );
    return this.parseSizeValue(this.getFirstRawRow(result)?.["size"]);
  }

  async getDatabaseJobRunsAsync(): Promise<DatabaseJobRuns[]> {
    const rows: {
      job_id: number;
      proc_name: string;
      hypertable_name: string | null;
      total_successes: string | null;
      total_failures: string | null;
    }[] = await this.connection("timescaledb_information.jobs as jobs")
      .leftJoin("timescaledb_information.job_stats as stats", "jobs.job_id", "stats.job_id")
      .select(
        "jobs.job_id",
        "jobs.proc_name",
        "jobs.hypertable_name",
        "stats.total_successes",
        "stats.total_failures",
      )
      .orderBy("jobs.job_id");
    return rows.map((row) => ({
      id: row.job_id,
      name: row.proc_name,
      hypertable: row.hypertable_name,
      successes: Number(row.total_successes ?? 0),
      failures: Number(row.total_failures ?? 0),
    }));
  }

  async getPostgresActivityAsync(): Promise<PostgresActivity> {
    const result = await this.connection.raw<{ rows: PostgresActivityRow[] }>(`
      SELECT
        pg_postmaster_start_time() AS started_at,
        current_setting('max_connections')::int AS connection_limit,
        clients.*,
        stats.xact_commit::float8 AS commits,
        stats.xact_rollback::float8 AS rollbacks,
        stats.tup_inserted::float8 AS rows_inserted,
        stats.tup_updated::float8 AS rows_updated,
        stats.tup_deleted::float8 AS rows_deleted,
        stats.blks_hit::float8 AS blocks_from_cache,
        stats.blks_read::float8 AS blocks_from_disk,
        stats.temp_bytes::float8 AS temporary_file_bytes,
        stats.deadlocks::float8 AS deadlocks
      FROM pg_stat_database stats
      CROSS JOIN (
        SELECT
          count(*) FILTER (WHERE state = 'active')::int AS active,
          count(*) FILTER (WHERE state LIKE 'idle in transaction%')::int AS idle_in_transaction,
          count(*) FILTER (WHERE state = 'idle')::int AS idle,
          count(*) FILTER (WHERE wait_event_type = 'Lock')::int AS waiting_for_lock,
          coalesce(max(extract(epoch FROM clock_timestamp() - xact_start)), 0)::float8
            AS longest_transaction_seconds
        FROM pg_stat_activity
        WHERE backend_type = 'client backend' AND pid <> pg_backend_pid()
      ) clients
      WHERE stats.datname = current_database()`);
    const row = result.rows[0]!;
    return {
      startedAt: row.started_at,
      connectionLimit: row.connection_limit,
      connections: {
        active: row.active,
        idle: row.idle,
        idleInTransaction: row.idle_in_transaction,
      },
      waitingForLock: row.waiting_for_lock,
      longestTransactionSeconds: row.longest_transaction_seconds,
      commits: row.commits,
      rollbacks: row.rollbacks,
      rowsInserted: row.rows_inserted,
      rowsUpdated: row.rows_updated,
      rowsDeleted: row.rows_deleted,
      blocksFromCache: row.blocks_from_cache,
      blocksFromDisk: row.blocks_from_disk,
      temporaryFileBytes: row.temporary_file_bytes,
      deadlocks: row.deadlocks,
    };
  }

  /** Before Postgres 18, pg_stat_io counts operations instead of bytes and leaves out the WAL. */
  async getPostgresIoAsync(): Promise<PostgresIo[]> {
    const version = await this.connection.raw<{ rows: { version: number }[] }>(
      "SELECT current_setting('server_version_num')::int AS version",
    );
    const { version: versionNumber } = version.rows[0]!;
    if (versionNumber < 160000) {
      return [];
    }
    const result = await this.connection.raw<{ rows: PostgresIo[] }>(
      versionNumber < 180000 ? POSTGRES_16_IO_QUERY : POSTGRES_18_IO_QUERY,
    );
    return result.rows;
  }

  /**
   * Adds up each Postgres process's proportional share of memory, so memory that processes share
   * is counted once. The container's own memory figure is not used because Raspberry Pi OS turns
   * off the kernel feature behind it by default.
   */
  async getPostgresMemoryAsync(): Promise<PostgresMemory | null> {
    if (!(await this.canReadServerFilesAsync())) {
      return null;
    }
    const result = await this.connection.raw<{
      rows: { [Key in keyof PostgresMemory]: number | null }[];
    }>(String.raw`
      WITH processes AS (
        SELECT pid FROM pg_stat_activity
        UNION
        SELECT split_part(pg_read_file('postmaster.pid'), E'\n', 1)::int
      ), usage AS (
        SELECT pg_read_file('/proc/' || pid || '/smaps_rollup', true) AS smaps FROM processes
      )
      SELECT
        sum(substring(smaps FROM 'Pss_Anon:\s+(\d+)')::float8) * 1024 AS "privateBytes",
        sum(substring(smaps FROM 'Pss_Shmem:\s+(\d+)')::float8) * 1024 AS "sharedBytes",
        sum(substring(smaps FROM 'Pss_File:\s+(\d+)')::float8) * 1024 AS "fileBytes"
      FROM usage`);
    const { privateBytes, sharedBytes, fileBytes } = result.rows[0]!;
    return privateBytes == null || sharedBytes == null || fileBytes == null
      ? null
      : { privateBytes, sharedBytes, fileBytes };
  }

  /** `cgroup.type` exists only inside a container; without one, `cpu.stat` covers the whole machine. */
  async getPostgresCpuAsync(): Promise<PostgresCpu | null> {
    if (!(await this.canReadServerFilesAsync())) {
      return null;
    }
    const result = await this.connection.raw<{
      rows: { [Key in keyof PostgresCpu]: number | null }[];
    }>(String.raw`
      SELECT
        substring(cpu FROM 'user_usec (\d+)')::float8 / 1e6 AS "userSeconds",
        substring(cpu FROM 'system_usec (\d+)')::float8 / 1e6 AS "systemSeconds"
      FROM (
        SELECT CASE WHEN pg_read_file('/sys/fs/cgroup/cgroup.type', true) IS NOT NULL
          THEN pg_read_file('/sys/fs/cgroup/cpu.stat', true) END AS cpu
      ) container`);
    const { userSeconds, systemSeconds } = result.rows[0]!;
    return userSeconds == null || systemSeconds == null ? null : { userSeconds, systemSeconds };
  }

  async getTableSizesAsync(): Promise<TableSize[]> {
    const result = await this.connection.raw<{ rows: TableSize[] }>(`
      SELECT hypertable_name AS "table",
        hypertable_approximate_size(
          format('%I.%I', hypertable_schema, hypertable_name)::regclass)::float8 AS "sizeBytes"
      FROM timescaledb_information.hypertables
      WHERE hypertable_schema = 'public'
      UNION ALL
      SELECT view_name,
        hypertable_approximate_size(format('%I.%I', materialization_hypertable_schema,
          materialization_hypertable_name)::regclass)::float8
      FROM timescaledb_information.continuous_aggregates
      WHERE view_schema = 'public'
      UNION ALL
      SELECT 'other', coalesce(sum(pg_total_relation_size(c.oid)), 0)::float8
      FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
        AND NOT EXISTS (
          SELECT 1 FROM timescaledb_information.hypertables h
          WHERE h.hypertable_schema = 'public' AND h.hypertable_name = c.relname
        )
      ORDER BY 1`);
    return result.rows;
  }

  private async canReadServerFilesAsync(): Promise<boolean> {
    const result = await this.connection.raw<{ rows: { allowed: boolean }[] }>(`
      SELECT pg_has_role('pg_read_server_files', 'USAGE')
        AND has_function_privilege('pg_read_file(text)', 'EXECUTE')
        AND has_function_privilege('pg_read_file(text, boolean)', 'EXECUTE') AS allowed`);
    return result.rows[0]!.allowed;
  }

  async backupDatabaseAsync(
    host: string,
    port: number,
    user: string,
    password: string,
    outputFile: string,
    logger: winston.Logger,
  ): Promise<void> {
    const tools = new PostgresTools({ host, port, user, password }, logger);
    return tools.backUpAsync(this.connection.client.database(), outputFile);
  }

  async validateBackupArchiveAsync(inputFile: string, logger: winston.Logger): Promise<void> {
    return validateArchiveAsync(inputFile, logger);
  }

  async swapRestoreDatabaseAsync(
    host: string,
    port: number,
    user: string,
    password: string,
    inputFile: string,
    logger: winston.Logger,
  ): Promise<void> {
    const tools = new PostgresTools({ host, port, user, password }, logger);
    const dbName = this.connection.client.database();
    const restoreDbName = `${dbName}-restore`;
    const oldDbName = `${dbName}-old`;
    let cleanupNeeded = false;

    try {
      await validateArchiveAsync(inputFile, logger);

      await tools.dropDatabaseIfExistsAsync(oldDbName);
      await tools.dropDatabaseIfExistsAsync(restoreDbName);
      await tools.createDatabaseAsync(restoreDbName);
      cleanupNeeded = true;

      await tools.restoreAsync(inputFile, restoreDbName);

      await tools.terminateOtherConnectionsAsync(dbName);
      await tools.terminateOtherConnectionsAsync(restoreDbName);
      await tools.swapDatabasesAsync({ live: dbName, replacement: restoreDbName, old: oldDbName });
    } catch (error) {
      if (cleanupNeeded) {
        try {
          await tools.dropDatabaseIfExistsAsync(restoreDbName);
          logger.warn("Cleaned up orphaned database after failed restore");
        } catch (cleanupError) {
          logger.error("Failed to clean up orphaned database after restore error", {
            err: cleanupError,
          });
        }
      }
      throw error;
    }
  }

  async deleteOldDatabaseAsync(logger: winston.Logger): Promise<void> {
    const oldDbName = `${this.connection.client.database()}-old`;
    const tools = new PostgresTools(
      {
        host: process.env["DATABASE_HOST"]!,
        port: parseInt(process.env["DATABASE_PORT"]!),
        user: process.env["DATABASE_USER"]!,
        password: process.env["DATABASE_PASSWORD"]!,
      },
      logger,
    );

    try {
      await tools.dropDatabaseIfExistsAsync(oldDbName);
      logger.info(`Deleted old database: ${oldDbName}`);
    } catch (err) {
      logger.error("Failed to delete old database", {
        "sproot.database.name": oldDbName,
        err,
      });
    }
  }

  async refreshAllAggregateTablesAsync(logger: winston.Logger): Promise<void> {
    logger.info("Refreshing aggregate tables...");

    const aggregateTables = [
      ...Object.entries(SENSOR_AGGREGATE_TABLES).map(([, name]) => ({
        name,
        rawTable: "sensor_data",
      })),
      ...Object.entries(OUTPUT_AGGREGATE_TABLES).map(([, name]) => ({
        name,
        rawTable: "output_data",
      })),
      ...Object.values(OUTPUT_POWER_AGGREGATE_TABLES).map((name) => ({
        name,
        rawTable: "output_data",
      })),
    ];

    for (const aggregateTable of aggregateTables) {
      try {
        const result = await this.refreshAggregateChunksAsync(
          aggregateTable.name,
          aggregateTable.rawTable,
          logger,
        );
        if (result) {
          logger.info(`Refreshed ${result.tableName}: ${result.minStart} to ${result.maxEnd}`);
        }
      } catch (error) {
        logger.error("Failed to refresh aggregate table", {
          "sproot.database.table": aggregateTable.name,
          err: error,
        });
      }
    }

    logger.info("Aggregate table refresh complete");
  }

  private async refreshAggregateChunksAsync(
    tableName: string,
    rawTable: string,
    logger: winston.Logger,
  ): Promise<{ tableName: string; minStart: string; maxEnd: string } | null> {
    const oldestResult = await this.connection(rawTable).min("logTime as oldest");
    const oldestTime = oldestResult[0]?.["oldest"];
    if (!oldestTime) {
      return null;
    }

    let windowEnd = new Date();
    let windowStart = this.alignToMonth(windowEnd);
    const refreshed: { minStart: string | null; maxEnd: string | null } = {
      minStart: null,
      maxEnd: null,
    };

    while (windowStart > oldestTime) {
      await this.refreshAggregateChunkAsync(tableName, windowStart, windowEnd, refreshed, logger);
      windowEnd = windowStart;
      windowStart = new Date(windowStart.getFullYear(), windowStart.getMonth() - 1, 1, 0, 0, 0, 0);
    }

    if (windowStart <= oldestTime) {
      await this.refreshAggregateChunkAsync(tableName, oldestTime, windowEnd, refreshed, logger);
    }

    if (refreshed.minStart === null || refreshed.maxEnd === null) {
      return null;
    }

    return { tableName, minStart: refreshed.minStart, maxEnd: refreshed.maxEnd };
  }

  /** Refreshes one window of an aggregate and widens the refreshed range on success. */
  private async refreshAggregateChunkAsync(
    tableName: string,
    windowStart: Date,
    windowEnd: Date,
    refreshed: { minStart: string | null; maxEnd: string | null },
    logger: winston.Logger,
  ): Promise<void> {
    const startStr = this.formatDbDate(windowStart);
    const endStr = this.formatDbDate(windowEnd);
    try {
      await refreshContinuousAggregateAsync(this.connection, tableName, {
        windowStart: startStr,
        windowEnd: endStr,
        ...this.refreshRetryOptions,
      });
      if (refreshed.minStart === null || startStr < refreshed.minStart) {
        refreshed.minStart = startStr;
      }
      if (refreshed.maxEnd === null || endStr > refreshed.maxEnd) {
        refreshed.maxEnd = endStr;
      }
    } catch (error) {
      logger.error("Failed to refresh aggregate chunk", {
        "sproot.database.table": tableName,
        "sproot.database.window.start": startStr,
        "sproot.database.window.end": endStr,
        err: error,
      });
    }
  }

  private alignToMonth(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), 1, 0, 0, 0, 0);
  }

  private formatDbDate(date: Date): string {
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  private getFirstRawRow(
    result: { rows?: unknown } | null | undefined,
  ): Record<string, unknown> | undefined {
    return Array.isArray(result?.rows)
      ? (result.rows[0] as Record<string, unknown> | undefined)
      : undefined;
  }

  private parseSizeValue(value: unknown): number {
    if (typeof value === "number") {
      return value;
    }

    if (typeof value === "string") {
      return parseFloat(value);
    }

    return 0;
  }
}
