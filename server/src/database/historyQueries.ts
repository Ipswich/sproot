import { DayBuckets, startOnTheHour } from "../history/dayBuckets";
import {
  Aggregate,
  AggregateTables,
  DEFAULT_LIMIT,
  DeviceHistory,
  MAX_LIMIT,
  HistoryPage,
} from "../history/QueryTypes";
import type { Knex } from "knex";

/** Names of the columns that differ between the history queries of sensors and outputs. */
export type HistoryColumns = {
  id: string;
  name: string;
  units: string;
  aggregateSuffix: "_data" | "_value";
};

export const SENSOR_HISTORY_COLUMNS: HistoryColumns = {
  id: "sensor_id",
  name: "metric",
  units: "units",
  aggregateSuffix: "_data",
};

export const OUTPUT_HISTORY_COLUMNS: HistoryColumns = {
  id: "output_id",
  name: "output_name",
  units: "output_units",
  aggregateSuffix: "_value",
};

export function normalizeBucketMinutes(bucketMinutes: number): number {
  if (!Number.isInteger(bucketMinutes) || bucketMinutes <= 0) {
    throw new Error(`Invalid bucketMinutes value: ${bucketMinutes}`);
  }
  return bucketMinutes;
}

export function getLookbackDate(since: Date, minutes: number): Date {
  const lookbackDate = new Date(since.getTime() - minutes * 60_000);
  return lookbackDate;
}

export function getRecentTailStart(since: Date, minutes: number, bucketMinutes: number): Date {
  const lookbackDate = getLookbackDate(since, minutes);
  const tailStart = new Date(since.getTime() - bucketMinutes * 60_000);
  const effectiveStart = tailStart > lookbackDate ? tailStart : lookbackDate;
  return effectiveStart;
}

export function extractPercentile(percentileData: unknown): number | null {
  if (percentileData == null) return null;
  if (typeof percentileData === "number")
    return Number.isNaN(percentileData) ? null : percentileData;
  if (typeof percentileData === "object" && !Array.isArray(percentileData)) {
    const obj = percentileData as Record<string, unknown>;
    if ("percentile" in obj) {
      const n = Number(obj["percentile"]);
      return Number.isNaN(n) ? null : n;
    }
    if ("p50" in obj) {
      const n = Number(obj["p50"]);
      return Number.isNaN(n) ? null : n;
    }
  }
  if (Array.isArray(percentileData) && percentileData.length > 0) {
    const n = Number(percentileData[0]);
    return Number.isNaN(n) ? null : n;
  }
  return null;
}

function safeNumber(val: unknown): number | null {
  if (val == null) return null;
  const num = Number(val);
  return Number.isNaN(num) ? null : num;
}

function getBucketTime(row: Record<string, unknown>): string {
  const bucket = row["bucket"];
  if (!(bucket instanceof Date)) {
    throw new Error("Row missing required 'bucket' column");
  }
  return bucket.toISOString();
}

export function extractRowAggregates(
  row: Record<string, unknown>,
  requestedAggregates: Aggregate[],
  columnSuffix: "_data" | "_value" = "_data",
): Record<string, unknown> {
  const value: Record<string, unknown> = { time: getBucketTime(row) };

  const rawAvg = row[`average${columnSuffix}`];
  const rawMin = row[`minimum${columnSuffix}`];
  const rawMax = row[`maximum${columnSuffix}`];
  const rawCount = row["sample_count"];
  const rawSum = row[`sum${columnSuffix}`];
  const rawStddev = row[`stddev${columnSuffix}`];
  const rawPercentile = row[`percentile${columnSuffix}`];
  const rawFirst = row[`first${columnSuffix}`];
  const rawLast = row[`last${columnSuffix}`];

  for (const agg of requestedAggregates) {
    switch (agg) {
      case "min":
        value["min"] = safeNumber(rawMin);
        break;
      case "max":
        value["max"] = safeNumber(rawMax);
        break;
      case "avg":
        value["avg"] = safeNumber(rawAvg);
        break;
      case "count":
        value["count"] = safeNumber(rawCount);
        break;
      case "sum": {
        if (rawSum !== undefined) {
          value["sum"] = safeNumber(rawSum);
          break;
        }
        const avg = safeNumber(rawAvg);
        const count = safeNumber(rawCount);
        value["sum"] = avg != null && count != null ? avg * count : null;
        break;
      }
      case "stddev":
        value["stddev"] = safeNumber(rawStddev);
        break;
      case "percentile":
        value["percentile"] = extractPercentile(rawPercentile);
        break;
      case "first":
        value["first"] = safeNumber(rawFirst);
        break;
      case "last":
        value["last"] = safeNumber(rawLast);
        break;
    }
  }

  return value;
}

export function getPageLimit(request: { limit?: number }): number {
  return Math.min(request.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
}

/**
 * Builds the response for one page of a single device's history. The rows must be ordered newest
 * first and queried with one more than the limit, which shows whether another page follows.
 */
export function buildHistoryPage(
  rows: Array<Record<string, unknown>>,
  limit: number,
  columns: HistoryColumns,
  aggregates: readonly Aggregate[],
): HistoryPage {
  const page = rows.slice(0, limit);
  const valuesByTime = new Map(
    page.map((row) => [
      getBucketTime(row),
      extractRowAggregates(row, [...aggregates], columns.aggregateSuffix),
    ]),
  );
  const times = [...valuesByTime.keys()].sort(
    (left, right) => new Date(right).getTime() - new Date(left).getTime(),
  );

  const response: HistoryPage = {
    xAxis: { field: "time", values: times },
    data: null,
  };
  const oldestRow = page.at(-1);
  if (rows.length > limit && oldestRow) {
    response.nextCursor = Buffer.from(getBucketTime(oldestRow)).toString("base64");
  }
  const device = page[0];
  if (device) {
    response.data = {
      id: device[columns.id] as number,
      name: device[columns.name] as string,
      units: device[columns.units] as string,
      statistics: Object.fromEntries(
        aggregates.map((aggregate) => [
          aggregate,
          times.map((time) => valuesByTime.get(time)![aggregate] as number | null),
        ]),
      ) as DeviceHistory["statistics"],
    };
  }
  return response;
}

export function timeBucket(knex: Knex, interval: string): Knex.Raw {
  return knex.raw('time_bucket(?::interval, "logTime")', [interval]);
}

/** The start of the day bucket that a row belongs to. The query must leave out rows from before the first one. */
export function dayBucket(
  knex: Knex,
  timeColumn: "bucket" | "logTime",
  { starts }: DayBuckets,
): Knex.Raw {
  return knex.raw("(?::timestamptz[])[width_bucket(??, ?::timestamptz[])]", [
    starts,
    timeColumn,
    starts,
  ]);
}

/**
 * Adds up the hourly summaries of a device by day, or the 5 minute ones when its days do not start on the hour. The
 * percentile is read only when asked for, since merging its sketches takes longer than everything else.
 */
export function buildDailyQuery(
  knex: Knex,
  tables: AggregateTables,
  days: DayBuckets,
  columns: HistoryColumns,
  {
    filter,
    limit,
    percentile,
  }: { filter: Knex.QueryCallback; limit: number; percentile: number | null },
) {
  const suffix = columns.aggregateSuffix;
  const [average, minimum, maximum, deviation, first, last] = [
    "average",
    "minimum",
    "maximum",
    "stddev",
    "first",
    "last",
  ].map((name) => `${name}${suffix}`);
  const isSensor = suffix === "_data";

  return (
    knex(tables[startOnTheHour(days) ? "1h" : "5m"])
      .select(
        knex.raw("? AS bucket", [dayBucket(knex, "bucket", days)]),
        columns.id,
        ...(isSensor ? ["metric", knex.raw("first(units, bucket) AS units")] : []),
        knex.raw("SUM(sample_count) AS sample_count"),
        knex.raw(`SUM(${average} * sample_count) / SUM(sample_count) AS ${average}`),
        knex.raw(`MIN(${minimum}) AS ${minimum}`),
        knex.raw(`MAX(${maximum}) AS ${maximum}`),
        // Adds the variation within the summaries to the variation between their averages.
        knex.raw(`
        SQRT(GREATEST(
          SUM((sample_count - 1) * COALESCE(${deviation}, 0) ^ 2)
            + SUM(sample_count * ${average} ^ 2)
            - SUM(sample_count * ${average}) ^ 2 / SUM(sample_count),
          0
        ) / NULLIF(SUM(sample_count) - 1, 0)) AS ${deviation}`),
        knex.raw(`first(${first}, bucket) AS ${first}`),
        knex.raw(`last(${last}, bucket) AS ${last}`),
        ...(percentile === null
          ? []
          : [
              knex.raw(`approx_percentile(?, rollup(percentile_sketch)) AS percentile${suffix}`, [
                percentile,
              ]),
            ]),
      )
      .where(filter)
      // By position, since the name "bucket" would mean the summary's own column.
      .groupByRaw(isSensor ? "1, 2, 3" : "1, 2")
      .orderByRaw("1 DESC")
      .limit(limit + 1)
  );
}

export function buildSensorRawQuery(
  knex: Knex,
  bucket: Knex.Raw,
  filter: Knex.QueryCallback,
  limit: number,
  percentile = 0.5,
) {
  return knex("sensor_data")
    .join("sensors", "sensor_data.sensor_id", "sensors.id")
    .select(
      knex.raw("? AS bucket", [bucket]),
      "sensor_id",
      "sensors.name as sensor_name",
      "metric",
      "units",
      knex.raw("COUNT(*) AS sample_count"),
      knex.raw("AVG(data)::numeric(12, 7) AS average_data"),
      knex.raw("MIN(data) AS minimum_data"),
      knex.raw("MAX(data) AS maximum_data"),
      knex.raw("STDDEV_SAMP(data) AS stddev_data"),
      knex.raw("approx_percentile(?, percentile_agg(data)) AS percentile_data", [percentile]),
      knex.raw('first(data, "logTime" ORDER BY "logTime" ASC) AS first_data'),
      knex.raw('last(data, "logTime" ORDER BY "logTime" DESC) AS last_data'),
    )
    .where(filter)
    .groupByRaw('"sensor_id", "sensors"."name", "metric", "units", "bucket"')
    .orderBy("bucket", "DESC")
    .limit(limit + 1);
}

export function buildOutputRawQuery(
  knex: Knex,
  bucket: Knex.Raw,
  filter: Knex.QueryCallback,
  limit: number,
  percentile = 0.5,
) {
  return knex("output_data")
    .join("outputs", "output_data.output_id", "outputs.id")
    .select(
      knex.raw("? AS bucket", [bucket]),
      "output_id",
      knex.raw('"outputs"."name" as output_name'),
      knex.raw("'%' as output_units"),
      knex.raw("COUNT(*) AS sample_count"),
      knex.raw("AVG(value)::numeric(12, 7) AS average_value"),
      knex.raw("MIN(value) AS minimum_value"),
      knex.raw("MAX(value) AS maximum_value"),
      knex.raw("STDDEV_SAMP(value) AS stddev_value"),
      knex.raw("approx_percentile(?, percentile_agg(value)) AS percentile_value", [percentile]),
      knex.raw('first(value, "logTime" ORDER BY "logTime" ASC) AS first_value'),
      knex.raw('last(value, "logTime" ORDER BY "logTime" DESC) AS last_value'),
    )
    .where(filter)
    .groupByRaw('"output_id", "outputs"."name", "bucket"')
    .orderBy("bucket", "DESC")
    .limit(limit + 1);
}
