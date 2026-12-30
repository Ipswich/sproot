import type { Knex } from "knex";

const METRICS = ["watts", "volts", "amps"] as const;

const VIEWS = [
  { name: "output_power_5m", bucket: "5 minutes", refreshFrom: "15 minutes" },
  { name: "output_power_1h", bucket: "1 hour", refreshFrom: "3 hours" },
  { name: "output_power_1d", bucket: "1 day", refreshFrom: "3 days" },
] as const;

export const config = {
  transaction: false,
};

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE "output_data"
    ${METRICS.map((metric) => `ADD COLUMN IF NOT EXISTS "${metric}" numeric(12, 4) NULL`).join(", ")};
  `);

  const statistics = METRICS.map(
    (metric) => `
      COUNT(${metric}) AS ${metric}_count,
      AVG(${metric})::numeric(12, 4) AS ${metric}_average,
      MIN(${metric}) AS ${metric}_minimum,
      MAX(${metric}) AS ${metric}_maximum`,
  ).join(",");

  for (const { name, bucket, refreshFrom } of VIEWS) {
    await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "${name}";`);
    await knex.raw(`
      CREATE MATERIALIZED VIEW "${name}"
      WITH (timescaledb.continuous) AS
      SELECT
        time_bucket(INTERVAL '${bucket}', "logTime") AS bucket,
        output_id,
        ${statistics},
        SUM(watts) AS watts_sum
      FROM "output_data"
      WHERE ${METRICS.map((metric) => `${metric} IS NOT NULL`).join(" OR ")}
      GROUP BY bucket, output_id
      WITH NO DATA;
    `);
    await knex.raw(`
      CREATE INDEX IF NOT EXISTS "idx_${name}_lookup"
      ON "${name}" ("output_id", bucket DESC);
    `);
    await knex.raw(`
      SELECT add_continuous_aggregate_policy('${name}',
        start_offset => INTERVAL '${refreshFrom}',
        end_offset => INTERVAL '1 minute',
        schedule_interval => INTERVAL '1 minute',
        if_not_exists => TRUE
      );
    `);
  }
}

export async function down(knex: Knex): Promise<void> {
  for (const { name } of VIEWS) {
    await knex.raw(`DROP MATERIALIZED VIEW IF EXISTS "${name}";`);
  }
  await knex.raw(`
    ALTER TABLE "output_data"
    ${METRICS.map((metric) => `DROP COLUMN IF EXISTS "${metric}"`).join(", ")};
  `);
}
