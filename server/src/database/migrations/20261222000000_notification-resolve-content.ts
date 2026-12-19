import type { Knex } from "knex";

/** Adds an optional message template for resolve notifications. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("notification_actions", (table) => {
    table.text("resolve_content").nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("notification_actions", (table) => {
    table.dropColumn("resolve_content");
  });
}
