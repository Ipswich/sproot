import type { Knex } from "knex";

/** The value an ESP32 output goes to when Sproot is unreachable. Null holds the value; existing outputs turn off. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("outputs", (table) => {
    table.integer("failsafeValue").nullable().defaultTo(0);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("outputs", (table) => {
    table.dropColumn("failsafeValue");
  });
}
