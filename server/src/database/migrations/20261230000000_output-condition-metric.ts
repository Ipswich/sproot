import type { Knex } from "knex";

/** Lets an output condition compare the output's power in watts, besides its level. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("output_conditions", (table) => {
    table.string("metric", 16).notNullable().defaultTo("value");
  });
}

/** Removes the conditions on power, because without a metric their watts would count as a level. */
export async function down(knex: Knex): Promise<void> {
  await knex("output_conditions").whereNot("metric", "value").delete();
  await knex.schema.alterTable("output_conditions", (table) => {
    table.dropColumn("metric");
  });
}
