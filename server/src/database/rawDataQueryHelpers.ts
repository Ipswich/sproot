import type { Knex } from "knex";

/**
 * Reads the minutes in an interval such as "15m", "1h", "1d" or "15 minutes". A bare number is
 * minutes. Throws for anything else.
 */
export function parseIntervalToMinutes(interval: string): number {
  const trimmed = interval.trim().toLowerCase();

  const shorthandMatch = trimmed.match(/^(\d+)m$/);
  if (shorthandMatch) {
    return parseInt(shorthandMatch[1]!, 10);
  }

  const hourShorthandMatch = trimmed.match(/^(\d+)h$/);
  if (hourShorthandMatch) {
    return parseInt(hourShorthandMatch[1]!, 10) * 60;
  }

  const dayShorthandMatch = trimmed.match(/^(\d+)d$/);
  if (dayShorthandMatch) {
    return parseInt(dayShorthandMatch[1]!, 10) * 1440;
  }

  const intervalMatch = trimmed.match(
    /^(\d+)\s*(minute|minutes|min|hour|hours|hr|hrs|day|days|d)$/,
  );
  if (intervalMatch) {
    const value = parseInt(intervalMatch[1]!, 10);
    const unit = intervalMatch[2]!;
    if (unit.startsWith("hour") || unit.startsWith("hr")) {
      return value * 60;
    }
    if (unit.startsWith("day")) {
      return value * 1440;
    }
    return value; // minutes
  }

  const numberMatch = trimmed.match(/^(\d+)$/);
  if (numberMatch) {
    return parseInt(numberMatch[1]!, 10);
  }

  throw new Error(
    `Unable to parse interval: "${interval}". Expected format like '15 minutes', '1h', or '15m'.`,
  );
}

export function buildSensorRawQuery(
  knex: Knex,
  interval: string,
  filter: Knex.QueryCallback,
  limit: number,
  percentile = 0.5,
) {
  const bucketExpr = knex.raw('time_bucket(?::interval, "logTime") AS bucket', [interval]);

  return knex("sensor_data")
    .join("sensors", "sensor_data.sensor_id", "sensors.id")
    .select(
      bucketExpr,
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
  interval: string,
  filter: Knex.QueryCallback,
  limit: number,
  percentile = 0.5,
) {
  const bucketExpr = knex.raw('time_bucket(?::interval, "logTime") AS bucket', [interval]);

  return knex("output_data")
    .join("outputs", "output_data.output_id", "outputs.id")
    .select(
      bucketExpr,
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
