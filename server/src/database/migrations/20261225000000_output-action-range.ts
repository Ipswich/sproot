import type { Knex } from "knex";

/** Lets an output action limit the levels it asks for. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("output_actions", (table) => {
    table.jsonb("range").nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("output_actions", (table) => {
    table.dropColumn("range");
  });
}
