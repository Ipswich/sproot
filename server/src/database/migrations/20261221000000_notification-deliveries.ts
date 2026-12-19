import type { Knex } from "knex";

/**
 * Links notification actions to the destinations they send to, and adds `notification_deliveries`,
 * the outbox of messages waiting for, or done with, delivery through Apprise.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("notification_action_destinations", (table) => {
    table
      .integer("notification_action_id")
      .notNullable()
      .references("notification_actions.id")
      .onDelete("CASCADE");
    table
      .integer("notification_destination_id")
      .notNullable()
      .references("notification_destinations.id")
      .onDelete("CASCADE");
    table.primary(["notification_action_id", "notification_destination_id"]);
  });

  await knex.schema.createTable("notification_deliveries", (table) => {
    table.increments("id").primary();
    table
      .integer("notification_destination_id")
      .notNullable()
      .references("notification_destinations.id")
      .onDelete("CASCADE");
    table
      .integer("notification_action_id")
      .nullable()
      .references("notification_actions.id")
      .onDelete("SET NULL");
    table
      .integer("notification_episode_id")
      .nullable()
      .references("notification_episodes.id")
      .onDelete("SET NULL");
    table.string("kind", 32).notNullable();
    table.text("title").notNullable();
    table.text("body").notNullable();
    table.string("severity", 16).notNullable();
    table.string("status", 16).notNullable();
    table.integer("attempts").notNullable().defaultTo(0);
    table.timestamp("next_attempt_at", { useTz: true }).notNullable();
    table.text("last_error").nullable();
    table.timestamp("created_at", { useTz: true }).notNullable();
    table.timestamp("sent_at", { useTz: true }).nullable();
    table.index(["status", "next_attempt_at"]);
    table.index(["notification_destination_id", "created_at"]);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable("notification_deliveries");
  await knex.schema.dropTable("notification_action_destinations");
}
