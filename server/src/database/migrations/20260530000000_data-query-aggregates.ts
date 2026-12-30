/**
 * Adds hourly and daily continuous aggregates of sensor and output data, and recreates the 5 minute
 * ones with percentiles. The timescaledb_toolkit extension provides `percentile_agg()`, which
 * approximates percentiles in constant space. `down` leaves the extension installed, since
 * something else may use it.
 */

import type { Knex } from "knex";

const SENSOR_1H_VIEW = "sensor_data_1h";
const SENSOR_1D_VIEW = "sensor_data_1d";
const OUTPUT_1H_VIEW = "output_data_1h";
const OUTPUT_1D_VIEW = "output_data_1d";

export const config = {
  transaction: false,
};

export async function up(knex: Knex): Promise<void> {
  await knex.raw("CREATE EXTENSION IF NOT EXISTS timescaledb_toolkit;");

  await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "${SENSOR_1H_VIEW}";`);
  await knex.raw(`
    CREATE MATERIALIZED VIEW "${SENSOR_1H_VIEW}"
    WITH (timescaledb.continuous) AS
    SELECT
      time_bucket(INTERVAL '1 hour', "logTime") AS bucket,
      sensor_id,
      metric,
      first(units, "logTime" ORDER BY "logTime" ASC) AS units,
      COUNT(*) AS sample_count,
      AVG(data)::numeric(12, 7) AS average_data,
      MIN(data) AS minimum_data,
      MAX(data) AS maximum_data,
      STDDEV_SAMP(data) AS stddev_data,
      MAX("logTime") AS last_log_time,
      percentile_agg(data) AS percentile_sketch,
      first(data, "logTime" ORDER BY "logTime" ASC) AS first_data,
      last(data, "logTime" ORDER BY "logTime" DESC) AS last_data
    FROM "sensor_data"
    GROUP BY bucket, sensor_id, metric
    WITH NO DATA;
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS "idx_sensor_data_1h_lookup"
    ON "${SENSOR_1H_VIEW}" ("sensor_id", "metric", bucket DESC);
  `);
  await knex.raw(`
    DO $$
    BEGIN
      PERFORM add_continuous_aggregate_policy('sensor_data_1h',
        start_offset => INTERVAL '3 hours',
        end_offset => INTERVAL '1 minute',
        schedule_interval => INTERVAL '1 minute'
      );
    EXCEPTION WHEN duplicate_object THEN
      RAISE NOTICE 'Continuous aggregate policy for sensor_data_1h already exists';
    END $$;
  `);

  await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "${SENSOR_1D_VIEW}";`);
  await knex.raw(`
    CREATE MATERIALIZED VIEW "${SENSOR_1D_VIEW}"
    WITH (timescaledb.continuous) AS
    SELECT
      time_bucket(INTERVAL '1 day', "logTime") AS bucket,
      sensor_id,
      metric,
      first(units, "logTime" ORDER BY "logTime" ASC) AS units,
      COUNT(*) AS sample_count,
      AVG(data)::numeric(12, 7) AS average_data,
      MIN(data) AS minimum_data,
      MAX(data) AS maximum_data,
      STDDEV_SAMP(data) AS stddev_data,
      MAX("logTime") AS last_log_time,
      percentile_agg(data) AS percentile_sketch,
      first(data, "logTime" ORDER BY "logTime" ASC) AS first_data,
      last(data, "logTime" ORDER BY "logTime" DESC) AS last_data
    FROM "sensor_data"
    GROUP BY bucket, sensor_id, metric
    WITH NO DATA;
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS "idx_sensor_data_1d_lookup"
    ON "${SENSOR_1D_VIEW}" ("sensor_id", "metric", bucket DESC);
  `);
  await knex.raw(`
    DO $$
    BEGIN
      PERFORM add_continuous_aggregate_policy('sensor_data_1d',
        start_offset => INTERVAL '3 days',
        end_offset => INTERVAL '1 minute',
        schedule_interval => INTERVAL '1 minute'
      );
    EXCEPTION WHEN duplicate_object THEN
      RAISE NOTICE 'Continuous aggregate policy for sensor_data_1d already exists';
    END $$;
  `);

  await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "${OUTPUT_1H_VIEW}";`);
  await knex.raw(`
    CREATE MATERIALIZED VIEW "${OUTPUT_1H_VIEW}"
    WITH (timescaledb.continuous) AS
    SELECT
      time_bucket(INTERVAL '1 hour', "logTime") AS bucket,
      output_id,
      COUNT(*) AS sample_count,
      AVG(value)::numeric(12, 7) AS average_value,
      MIN(value) AS minimum_value,
      MAX(value) AS maximum_value,
      STDDEV_SAMP(value) AS stddev_value,
      MAX("logTime") AS last_log_time,
      percentile_agg(value) AS percentile_sketch,
      first(value, "logTime" ORDER BY "logTime" ASC) AS first_value,
      last(value, "logTime" ORDER BY "logTime" DESC) AS last_value
    FROM "output_data"
    GROUP BY bucket, output_id
    WITH NO DATA;
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS "idx_output_data_1h_lookup"
    ON "${OUTPUT_1H_VIEW}" ("output_id", bucket DESC);
  `);
  await knex.raw(`
    DO $$
    BEGIN
      PERFORM add_continuous_aggregate_policy('output_data_1h',
        start_offset => INTERVAL '3 hours',
        end_offset => INTERVAL '1 minute',
        schedule_interval => INTERVAL '1 minute'
      );
    EXCEPTION WHEN duplicate_object THEN
      RAISE NOTICE 'Continuous aggregate policy for output_data_1h already exists';
    END $$;
  `);

  await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "${OUTPUT_1D_VIEW}";`);
  await knex.raw(`
    CREATE MATERIALIZED VIEW "${OUTPUT_1D_VIEW}"
    WITH (timescaledb.continuous) AS
    SELECT
      time_bucket(INTERVAL '1 day', "logTime") AS bucket,
      output_id,
      COUNT(*) AS sample_count,
      AVG(value)::numeric(12, 7) AS average_value,
      MIN(value) AS minimum_value,
      MAX(value) AS maximum_value,
      STDDEV_SAMP(value) AS stddev_value,
      MAX("logTime") AS last_log_time,
      percentile_agg(value) AS percentile_sketch,
      first(value, "logTime" ORDER BY "logTime" ASC) AS first_value,
      last(value, "logTime" ORDER BY "logTime" DESC) AS last_value
    FROM "output_data"
    GROUP BY bucket, output_id
    WITH NO DATA;
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS "idx_output_data_1d_lookup"
    ON "${OUTPUT_1D_VIEW}" ("output_id", bucket DESC);
  `);
  await knex.raw(`
    DO $$
    BEGIN
      PERFORM add_continuous_aggregate_policy('output_data_1d',
        start_offset => INTERVAL '3 days',
        end_offset => INTERVAL '1 minute',
        schedule_interval => INTERVAL '1 minute'
      );
    EXCEPTION WHEN duplicate_object THEN
      RAISE NOTICE 'Continuous aggregate policy for output_data_1d already exists';
    END $$;
  `);

  await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "sensor_data_5m";`);
  await knex.raw(`
    CREATE MATERIALIZED VIEW "sensor_data_5m"
    WITH (timescaledb.continuous) AS
    SELECT
      time_bucket(INTERVAL '5 minutes', "logTime") AS bucket,
      sensor_id,
      metric,
      first(units, "logTime" ORDER BY "logTime" ASC) AS units,
      COUNT(*) AS sample_count,
      AVG(data)::numeric(12, 7) AS average_data,
      MIN(data) AS minimum_data,
      MAX(data) AS maximum_data,
      STDDEV_SAMP(data) AS stddev_data,
      MAX("logTime") AS last_log_time,
      first(data, "logTime" ORDER BY "logTime" ASC) AS first_data,
      last(data, "logTime" ORDER BY "logTime" DESC) AS last_data,
      percentile_agg(data) AS percentile_sketch
    FROM "sensor_data"
    GROUP BY bucket, sensor_id, metric
    WITH NO DATA;
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS "idx_sensor_data_5m_lookup"
    ON "sensor_data_5m" ("sensor_id", "metric", bucket DESC);
  `);

  await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "output_data_5m";`);
  await knex.raw(`
    CREATE MATERIALIZED VIEW "output_data_5m"
    WITH (timescaledb.continuous) AS
    SELECT
      time_bucket(INTERVAL '5 minutes', "logTime") AS bucket,
      output_id,
      COUNT(*) AS sample_count,
      AVG(value)::numeric(12, 7) AS average_value,
      MIN(value) AS minimum_value,
      MAX(value) AS maximum_value,
      STDDEV_SAMP(value) AS stddev_value,
      MAX("logTime") AS last_log_time,
      first(value, "logTime" ORDER BY "logTime" ASC) AS first_value,
      last(value, "logTime" ORDER BY "logTime" DESC) AS last_value,
      percentile_agg(value) AS percentile_sketch
    FROM "output_data"
    GROUP BY bucket, output_id
    WITH NO DATA;
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS "idx_output_data_5m_lookup"
    ON "output_data_5m" ("output_id", bucket DESC);
  `);

  await knex.raw(`
    DO $$
    BEGIN
      PERFORM add_continuous_aggregate_policy('sensor_data_5m',
        start_offset => INTERVAL '15 minutes',
        end_offset => INTERVAL '1 minute',
        schedule_interval => INTERVAL '1 minute'
      );
    EXCEPTION WHEN duplicate_object THEN
      RAISE NOTICE 'Continuous aggregate policy for sensor_data_5m already exists';
    END $$;
  `);
  await knex.raw(`
    DO $$
    BEGIN
      PERFORM add_continuous_aggregate_policy('output_data_5m',
        start_offset => INTERVAL '15 minutes',
        end_offset => INTERVAL '1 minute',
        schedule_interval => INTERVAL '1 minute'
      );
    EXCEPTION WHEN duplicate_object THEN
      RAISE NOTICE 'Continuous aggregate policy for output_data_5m already exists';
    END $$;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`SELECT remove_continuous_aggregate_policy('sensor_data_5m');`);
  await knex.raw(`SELECT remove_continuous_aggregate_policy('output_data_5m');`);
  await knex.raw(`SELECT remove_continuous_aggregate_policy('${SENSOR_1H_VIEW}');`);
  await knex.raw(`SELECT remove_continuous_aggregate_policy('${SENSOR_1D_VIEW}');`);
  await knex.raw(`SELECT remove_continuous_aggregate_policy('${OUTPUT_1H_VIEW}');`);
  await knex.raw(`SELECT remove_continuous_aggregate_policy('${OUTPUT_1D_VIEW}');`);
  await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "sensor_data_5m";`);
  await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "output_data_5m";`);
  await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "${SENSOR_1H_VIEW}";`);
  await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "${SENSOR_1D_VIEW}";`);
  await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "${OUTPUT_1H_VIEW}";`);
  await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "${OUTPUT_1D_VIEW}";`);

  await knex.raw(`
    CREATE MATERIALIZED VIEW "sensor_data_5m"
    WITH (timescaledb.continuous) AS
    SELECT
      time_bucket(INTERVAL '5 minutes', "logTime") AS bucket,
      sensor_id,
      metric,
      units,
      COUNT(*) AS sample_count,
      AVG(data)::numeric(12, 7) AS average_data,
      MIN(data) AS minimum_data,
      MAX(data) AS maximum_data,
      MAX("logTime") AS last_log_time
    FROM "sensor_data"
    GROUP BY bucket, sensor_id, metric, units
    WITH NO DATA;
  `);
  await knex.raw(`
    CREATE MATERIALIZED VIEW "output_data_5m"
    WITH (timescaledb.continuous) AS
    SELECT
      time_bucket(INTERVAL '5 minutes', "logTime") AS bucket,
      output_id,
      COUNT(*) AS sample_count,
      MIN(value) AS minimum_value,
      MAX(value) AS maximum_value,
      MAX("logTime") AS last_log_time
    FROM "output_data"
    GROUP BY bucket, output_id
    WITH NO DATA;
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS "idx_sensor_data_5m_lookup"
    ON "sensor_data_5m" ("sensor_id", "metric", bucket DESC);
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS "idx_output_data_5m_lookup"
    ON "output_data_5m" ("output_id", bucket DESC);
  `);
  for (const view of ["sensor_data_5m", "output_data_5m"]) {
    await knex.raw(`
      SELECT add_continuous_aggregate_policy(
        '${view}',
        start_offset => INTERVAL '8 days',
        end_offset => INTERVAL '5 minutes',
        schedule_interval => INTERVAL '1 minute'
      );
    `);
  }
}
