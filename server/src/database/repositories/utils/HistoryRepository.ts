import {
  DEFAULT_AGGREGATES,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  OutputDataQueryRequest,
  OutputDataQueryResponse,
  SensorDataQueryRequest,
  SensorDataQueryResponse,
} from "@sproot/common/api/v2/QueryTypes";
import { SDBOutputState } from "@sproot/common/database/SDBOutputState";
import { SDBReading } from "@sproot/common/database/SDBReading";
import { Knex } from "knex";
import { dbToIso } from "../../../utils/dateUtils";
import { formatOutputDataQueryRows, formatSensorDataQueryRows } from "../../databaseQueryUtils";
import { buildOutputRawQuery, buildSensorRawQuery } from "../../rawDataQueryHelpers";
import { BaseKnexRepository } from "./BaseKnexRepository";

/** SQLSTATE class 22 covers malformed, out-of-range and non-positive intervals. */
const DATA_EXCEPTION_CLASS = "22";

/** SQLSTATE that `time_bucket` reports for intervals that mix months with days or time. */
const FEATURE_NOT_SUPPORTED = "0A000";

function isUnusableValueError(error: unknown): boolean {
  const code = String((error as { code?: unknown }).code);
  return code.startsWith(DATA_EXCEPTION_CLASS) || code === FEATURE_NOT_SUPPORTED;
}

/** Queries the history of sensors and outputs, from the raw tables or their continuous aggregates. */
export abstract class HistoryRepository extends BaseKnexRepository {
  protected normalizeReadings(readings: SDBReading[], toIsoString: boolean): SDBReading[] {
    return readings.map((reading) => ({
      ...reading,
      logTime: this.normalizeLogTime(reading.logTime, toIsoString),
    }));
  }

  protected normalizeOutputStates(
    states: SDBOutputState[],
    toIsoString: boolean,
  ): SDBOutputState[] {
    return states.map((state) => ({
      ...state,
      logTime: this.normalizeLogTime(state.logTime, toIsoString),
    }));
  }

  protected normalizeLogTime(
    value: string | Date | null | undefined,
    toIsoString: boolean,
  ): string {
    const isoValue = dbToIso(value);
    if (!isoValue) {
      return "";
    }

    if (toIsoString || value instanceof Date) {
      return isoValue;
    }

    return typeof value === "string" ? value : isoValue;
  }

  protected mergeSensorReadings(baseRows: SDBReading[], tailRows: SDBReading[]): SDBReading[] {
    const mergedRows = new Map<string, SDBReading>();
    for (const row of baseRows) {
      mergedRows.set(`${row.metric}:${dbToIso(row.logTime) ?? row.logTime}`, row);
    }
    for (const row of tailRows) {
      mergedRows.set(`${row.metric}:${dbToIso(row.logTime) ?? row.logTime}`, row);
    }

    return [...mergedRows.values()].sort((left, right) => {
      const timeDifference = new Date(left.logTime).getTime() - new Date(right.logTime).getTime();
      if (timeDifference !== 0) {
        return timeDifference;
      }

      return left.metric.localeCompare(right.metric);
    });
  }

  protected mergeOutputStates(
    baseRows: SDBOutputState[],
    tailRows: SDBOutputState[],
  ): SDBOutputState[] {
    const mergedRows = new Map<string, SDBOutputState>();
    for (const row of baseRows) {
      mergedRows.set(dbToIso(row.logTime) ?? String(row.logTime), row);
    }
    for (const row of tailRows) {
      mergedRows.set(dbToIso(row.logTime) ?? String(row.logTime), row);
    }

    return [...mergedRows.values()].sort(
      (left, right) => new Date(left.logTime).getTime() - new Date(right.logTime).getTime(),
    );
  }

  protected getRawRows<T>(result: unknown): T[] {
    return Array.isArray((result as { rows?: T[] })?.rows) ? (result as { rows: T[] }).rows : [];
  }

  /**
   * Limits a history query to the request's device and time range, and to the reading types if any. The end of the
   * range is included, but a cursor is not, since its bucket ended the previous page.
   */
  protected buildHistoryFilter(
    request: SensorDataQueryRequest | OutputDataQueryRequest,
    idColumn: "sensor_id" | "output_id",
    timeColumn: "bucket" | "logTime",
    readingTypes: string[] = [],
  ): Knex.QueryCallback {
    const cursor = this.parseCursor(request.cursor);
    const start = new Date(request.timeRange.start);
    const end = new Date(request.timeRange.end);

    return (query) => {
      query.where(idColumn, request.id).where(timeColumn, ">=", start);
      if (cursor) {
        query.where(timeColumn, "<", cursor);
      } else {
        query.where(timeColumn, "<=", end);
      }
      if (readingTypes.length > 0) {
        query.whereIn("metric", readingTypes);
      }
    };
  }

  protected async querySensorDataAggregateAsync(
    request: SensorDataQueryRequest,
    aggregateTableName: string,
  ): Promise<SensorDataQueryResponse> {
    const limit = Math.min(request.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
    const filter = this.buildHistoryFilter(request, "sensor_id", "bucket", request.readingTypes);

    const query = this.connection(aggregateTableName)
      .select(
        "bucket",
        "sensor_id",
        "metric",
        "units",
        "sample_count",
        "average_data",
        "minimum_data",
        "maximum_data",
        "stddev_data",
        "first_data",
        "last_data",
        this.connection.raw("approx_percentile(?, percentile_sketch) AS percentile_data", [
          request.percentile ?? 0.5,
        ]),
      )
      .where(filter)
      .orderBy("bucket", "DESC")
      .limit(limit + 1);

    const rows = (await query) as Array<Record<string, unknown>>;
    this.assertSingleReadingType(rows);
    const hasMoreRows = rows.length > limit;
    const truncated = hasMoreRows ? rows.slice(0, limit) : rows;

    let nextCursor: string | undefined;
    if (hasMoreRows && truncated.length > 0) {
      const lastRow = truncated[truncated.length - 1]!;
      const bucketValue = lastRow["bucket"] as string | Date | null | undefined;
      nextCursor = Buffer.from(dbToIso(bucketValue) ?? String(bucketValue)).toString("base64");
    }

    return formatSensorDataQueryRows(
      truncated,
      [...(request.aggregates ?? DEFAULT_AGGREGATES)],
      nextCursor,
    );
  }

  protected async queryOutputDataAggregateAsync(
    request: OutputDataQueryRequest,
    aggregateTableName: string,
  ): Promise<OutputDataQueryResponse> {
    const limit = Math.min(request.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
    const filter = this.buildHistoryFilter(request, "output_id", "bucket");

    const query = this.connection(aggregateTableName)
      .join("outputs", `${aggregateTableName}.output_id`, "outputs.id")
      .select(
        "bucket",
        "output_id",
        this.connection.raw('"outputs"."name" as output_name'),
        this.connection.raw("'%' as output_units"),
        "sample_count",
        "average_value",
        "minimum_value",
        "maximum_value",
        "stddev_value",
        "first_value",
        "last_value",
        this.connection.raw("approx_percentile(?, percentile_sketch) AS percentile_value", [
          request.percentile ?? 0.5,
        ]),
      )
      .where(filter)
      .orderBy("bucket", "DESC")
      .limit(limit + 1);

    const rows = (await query) as Array<Record<string, unknown>>;
    const hasMoreRows = rows.length > limit;
    const truncated = hasMoreRows ? rows.slice(0, limit) : rows;

    let nextCursor: string | undefined;
    if (hasMoreRows && truncated.length > 0) {
      const lastRow = truncated[truncated.length - 1]!;
      const bucketValue = lastRow["bucket"] as string | Date | null | undefined;
      nextCursor = Buffer.from(dbToIso(bucketValue) ?? String(bucketValue)).toString("base64");
    }

    return formatOutputDataQueryRows(
      truncated,
      [...(request.aggregates ?? DEFAULT_AGGREGATES)],
      nextCursor,
    );
  }

  protected async querySensorDataRawAsync(
    request: SensorDataQueryRequest,
    interval: string,
  ): Promise<SensorDataQueryResponse> {
    const limit = Math.min(request.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
    const filter = this.buildHistoryFilter(request, "sensor_id", "logTime", request.readingTypes);
    const query = buildSensorRawQuery(this.connection, interval, filter, limit, request.percentile);

    const rows = await this.runDownsampledQueryAsync(query, interval);
    this.assertSingleReadingType(rows);
    const hasMoreRows = rows.length > limit;
    const truncated = hasMoreRows ? rows.slice(0, limit) : rows;

    let nextCursor: string | undefined;
    if (hasMoreRows && truncated.length > 0) {
      const lastRow = truncated[truncated.length - 1]!;
      const bucketValue = lastRow["bucket"] as string | Date | null | undefined;
      nextCursor = Buffer.from(dbToIso(bucketValue) ?? String(bucketValue)).toString("base64");
    }

    return formatSensorDataQueryRows(
      truncated,
      [...(request.aggregates ?? DEFAULT_AGGREGATES)],
      nextCursor,
    );
  }

  protected async queryOutputDataRawAsync(
    request: OutputDataQueryRequest,
    interval: string,
  ): Promise<OutputDataQueryResponse> {
    const limit = Math.min(request.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
    const filter = this.buildHistoryFilter(request, "output_id", "logTime");
    const query = buildOutputRawQuery(this.connection, interval, filter, limit, request.percentile);

    const rows = await this.runDownsampledQueryAsync(query, interval);
    const hasMoreRows = rows.length > limit;
    const truncated = hasMoreRows ? rows.slice(0, limit) : rows;

    let nextCursor: string | undefined;
    if (hasMoreRows && truncated.length > 0) {
      const lastRow = truncated[truncated.length - 1]!;
      const bucketValue = lastRow["bucket"] as string | Date | null | undefined;
      nextCursor = Buffer.from(dbToIso(bucketValue) ?? String(bucketValue)).toString("base64");
    }

    return formatOutputDataQueryRows(
      truncated,
      [...(request.aggregates ?? DEFAULT_AGGREGATES)],
      nextCursor,
    );
  }

  /** A response holds one reading type, so rows of several cannot be returned or paged through. */
  private assertSingleReadingType(rows: Array<Record<string, unknown>>): void {
    if (rows.some((row) => row["metric"] !== rows[0]!["metric"])) {
      throw new MultipleReadingTypesError("readingTypes must select a single reading type");
    }
  }

  /**
   * Runs the query, and throws `InvalidDownsampleError` when the interval is unusable. PostgreSQL
   * does not evaluate the interval when no rows match, so an empty result is checked separately.
   */
  protected async runDownsampledQueryAsync(
    query: PromiseLike<unknown>,
    interval: string,
  ): Promise<Array<Record<string, unknown>>> {
    let rows: Array<Record<string, unknown>> = [];
    let queryError: unknown;
    try {
      rows = (await query) as Array<Record<string, unknown>>;
    } catch (error) {
      if (!isUnusableValueError(error)) {
        throw error;
      }
      queryError = error;
    }

    if (rows.length === 0 && !(await this.isUsableBucketWidthAsync(interval))) {
      throw new InvalidDownsampleError("downsample must be a valid, positive interval");
    }
    if (queryError) {
      throw queryError;
    }
    return rows;
  }

  private async isUsableBucketWidthAsync(interval: string): Promise<boolean> {
    try {
      await this.connection.raw("SELECT time_bucket(?::interval, now())", [interval]);
      return true;
    } catch (error) {
      if (isUnusableValueError(error)) {
        return false;
      }
      throw error;
    }
  }

  protected parseCursor(cursor: string | undefined): Date | undefined {
    if (!cursor) {
      return undefined;
    }

    try {
      const decoded = Buffer.from(cursor, "base64").toString();
      const date = new Date(decoded);
      if (isNaN(date.getTime())) {
        throw new InvalidCursorError(`Invalid cursor timestamp: ${decoded}`);
      }
      return date;
    } catch {
      throw new InvalidCursorError("Invalid cursor: must be base64-encoded ISO 8601 timestamp");
    }
  }
}

export class InvalidDownsampleError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export class MultipleReadingTypesError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export class InvalidCursorError extends Error {
  constructor(message: string) {
    super(message);
  }
}
