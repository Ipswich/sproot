import type { Knex } from "knex";

/** Lets the level of an output action vary by itself. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("output_actions", (table) => {
    table.jsonb("variation").nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("output_actions", (table) => {
    table.dropColumn("variation");
  });
}
