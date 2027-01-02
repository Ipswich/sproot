import { OutputDataQueryRequest, SensorDataQueryRequest } from "../../../history/QueryTypes";
import {
  DayBuckets,
  getBucketsAround,
  getCompleteDays,
  parseDayCount,
} from "../../../history/dayBuckets";
import { dayBucket, timeBucket } from "../../historyQueries";
import { Knex } from "knex";
import { BaseKnexRepository } from "./BaseKnexRepository";

/** SQLSTATE class 22 covers malformed, out-of-range and non-positive intervals. */
const DATA_EXCEPTION_CLASS = "22";

/** SQLSTATE that `time_bucket` reports for intervals that mix months with days or time. */
const FEATURE_NOT_SUPPORTED = "0A000";

function isUnusableValueError(error: unknown): boolean {
  const code = String((error as { code?: unknown }).code);
  return code.startsWith(DATA_EXCEPTION_CLASS) || code === FEATURE_NOT_SUPPORTED;
}

/** What the history queries of sensors and outputs share. */
export abstract class HistoryRepository extends BaseKnexRepository {
  /** Combines the rows by time and metric, where a tail row replaces the base row it matches. */
  protected mergeHistory<T extends { logTime: Date; metric?: string }>(
    baseRows: T[],
    tailRows: T[],
  ): T[] {
    const mergedRows = new Map(
      [...baseRows, ...tailRows].map((row) => [
        `${row.metric ?? ""}:${row.logTime.getTime()}`,
        row,
      ]),
    );

    return [...mergedRows.values()].sort(
      (left, right) =>
        left.logTime.getTime() - right.logTime.getTime() ||
        (left.metric ?? "").localeCompare(right.metric ?? ""),
    );
  }

  protected getRawRows<T>(result: unknown): T[] {
    return Array.isArray((result as { rows?: T[] })?.rows) ? (result as { rows: T[] }).rows : [];
  }

  /**
   * Limits a history query to the request's device and time range, and to the reading types if any.
   * The end of the range is included, but a cursor is not, since its bucket ended the previous page.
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

  /**
   * The days that start in the request's time range, or null when there are none. Each is counted in
   * full, even when it ends after the range. A cursor ends the range before the day it names.
   */
  protected getRequestedDays(
    request: SensorDataQueryRequest | OutputDataQueryRequest,
  ): DayBuckets | null {
    const cursor = this.parseCursor(request.cursor);
    return getCompleteDays(
      new Date(request.timeRange.start),
      cursor ? new Date(cursor.getTime() - 1) : new Date(request.timeRange.end),
    );
  }

  /** Limits a query of summaries to a device and days, and to the reading types if any. */
  protected buildDaysFilter(
    request: SensorDataQueryRequest | OutputDataQueryRequest,
    idColumn: "sensor_id" | "output_id",
    { starts, end }: DayBuckets,
    readingTypes: string[] = [],
  ): Knex.QueryCallback {
    return (query) => {
      query.where(idColumn, request.id).where("bucket", ">=", starts[0]!).where("bucket", "<", end);
      if (readingTypes.length > 0) {
        query.whereIn("metric", readingTypes);
      }
    };
  }

  /** Groups recorded data by the interval: by days in the server's time zone, or by another length of time. */
  protected getRawBucket(
    request: SensorDataQueryRequest | OutputDataQueryRequest,
    interval: string,
  ): Knex.Raw {
    const dayCount = parseDayCount(interval);
    if (dayCount === null) {
      return timeBucket(this.connection, interval);
    }
    const { start, end } = request.timeRange;
    return dayBucket(
      this.connection,
      "logTime",
      getBucketsAround(
        new Date(start),
        this.parseCursor(request.cursor) ?? new Date(end),
        dayCount,
      ),
    );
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
