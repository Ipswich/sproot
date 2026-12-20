import type { Knex } from "knex";

/** Places outbound notifications are sent through Apprise. `apprise_url` is stored encrypted. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("notification_destinations", (table) => {
    table.increments("id").primary();
    table.string("name", 64).notNullable();
    table.text("apprise_url").notNullable();
    table.string("scheme", 32).notNullable();
    table.string("min_severity", 16).notNullable().defaultTo("info");
    table.integer("max_per_hour").notNullable().defaultTo(20);
    table.integer("max_body_length").nullable();
    table.boolean("enabled").notNullable().defaultTo(true);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable("notification_destinations");
}
