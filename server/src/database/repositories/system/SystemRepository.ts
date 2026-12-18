import { OUTPUT_AGGREGATE_TABLES, SENSOR_AGGREGATE_TABLES } from "@sproot/common/api/v2/QueryTypes";
import type { DatabaseJobRuns, ISystemRepository } from "./ISystemRepository";
import { Knex } from "knex";
import * as winston from "winston";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import {
  refreshContinuousAggregateAsync,
  RefreshOptions,
} from "../../ContinuousAggregateUtilities";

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

  async backupDatabaseAsync(
    host: string,
    port: number,
    user: string,
    password: string,
    outputFile: string,
    logger: winston.Logger,
  ): Promise<void> {
    return this.backupDatabaseArchiveAsync(host, port, user, password, outputFile, logger);
  }

  override async validateBackupArchiveAsync(
    inputFile: string,
    logger: winston.Logger,
  ): Promise<void> {
    return super.validateBackupArchiveAsync(inputFile, logger);
  }

  async swapRestoreDatabaseAsync(
    host: string,
    port: number,
    user: string,
    password: string,
    inputFile: string,
    logger: winston.Logger,
  ): Promise<void> {
    const dbName = this.connection.client.database();
    const restoreDbName = `${dbName}-restore`;
    const oldDbName = `${dbName}-old`;
    let cleanupNeeded = false;

    try {
      await super.validateBackupArchiveAsync(inputFile, logger);

      await this.dropDatabaseIfExistsAsync(host, port, user, password, oldDbName, logger);
      await this.dropDatabaseIfExistsAsync(host, port, user, password, restoreDbName, logger);
      await this.createDatabaseAsync(host, port, user, password, restoreDbName, logger);
      cleanupNeeded = true;

      await this.restoreDatabaseArchiveAsync(
        host,
        port,
        user,
        password,
        inputFile,
        restoreDbName,
        logger,
      );

      await this.terminateOtherConnectionsAsync(host, port, user, password, dbName, logger);
      await this.renameDatabaseAsync(host, port, user, password, dbName, oldDbName, logger);
      await this.renameDatabaseAsync(host, port, user, password, restoreDbName, dbName, logger);
    } catch (error) {
      if (cleanupNeeded) {
        try {
          await this.dropDatabaseIfExistsAsync(host, port, user, password, restoreDbName, logger);
          await this.dropDatabaseIfExistsAsync(host, port, user, password, oldDbName, logger);
          logger.warn("Cleaned up orphaned databases after failed restore");
        } catch (cleanupError) {
          logger.error(
            `Failed to clean up orphaned databases after restore error: ${(cleanupError as Error).message}`,
            { err: cleanupError },
          );
        }
      }
      throw error;
    }
  }

  async deleteOldDatabaseAsync(logger: winston.Logger): Promise<void> {
    const dbName = this.connection.client.database();
    const oldDbName = `${dbName}-old`;
    const host = process.env["DATABASE_HOST"]!;
    const port = parseInt(process.env["DATABASE_PORT"]!);
    const user = process.env["DATABASE_USER"]!;
    const password = process.env["DATABASE_PASSWORD"]!;

    try {
      await this.dropDatabaseIfExistsAsync(host, port, user, password, oldDbName, logger);
      logger.info(`Deleted old database: ${oldDbName}`);
    } catch (err) {
      logger.error(`Failed to delete old database ${oldDbName}: ${err}`, {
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
        logger.error(`Failed to refresh aggregate table ${aggregateTable.name}: ${error}`, {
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
      logger.error(`Failed to refresh ${tableName} chunk ${startStr} to ${endStr}: ${error}`, {
        "sproot.database.table": tableName,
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
}
