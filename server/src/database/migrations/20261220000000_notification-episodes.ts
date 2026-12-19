import type { Knex } from "knex";

/**
 * Adds when and how often a notification action notifies, and `notification_episodes`, one row
 * for each stretch of time an action was triggered. An open episode (`resolved_at` null) is the
 * action's current triggered state, so the partial unique index allows one per action.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("notification_actions", (table) => {
    table.string("severity", 16).notNullable().defaultTo("warning");
    table.boolean("notify_on_resolve").notNullable().defaultTo(true);
    table.integer("trigger_delay_seconds").notNullable().defaultTo(0);
    table.integer("resolve_delay_seconds").notNullable().defaultTo(60);
    table.integer("cooldown_seconds").notNullable().defaultTo(300);
    table.integer("renotify_seconds").nullable();
    table.timestamp("data_unavailable_notified_at", { useTz: true }).nullable();
  });

  await knex.schema.createTable("notification_episodes", (table) => {
    table.increments("id").primary();
    table
      .integer("notification_action_id")
      .notNullable()
      .references("notification_actions.id")
      .onDelete("CASCADE");
    table.timestamp("triggered_at", { useTz: true }).notNullable();
    table.jsonb("trigger_conditions").notNullable();
    table.timestamp("notified_at", { useTz: true }).nullable();
    table.timestamp("last_notified_at", { useTz: true }).nullable();
    table.timestamp("resolved_at", { useTz: true }).nullable();
    table.jsonb("resolve_conditions").nullable();
    table.string("end_reason", 32).nullable();
    table.timestamp("unknown_since", { useTz: true }).nullable();
    table.index(["notification_action_id", "triggered_at"]);
  });

  await knex.raw(
    "CREATE UNIQUE INDEX notification_episodes_one_open_per_action ON notification_episodes (notification_action_id) WHERE resolved_at IS NULL",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable("notification_episodes");
  await knex.schema.alterTable("notification_actions", (table) => {
    table.dropColumn("severity");
    table.dropColumn("notify_on_resolve");
    table.dropColumn("trigger_delay_seconds");
    table.dropColumn("resolve_delay_seconds");
    table.dropColumn("cooldown_seconds");
    table.dropColumn("renotify_seconds");
    table.dropColumn("data_unavailable_notified_at");
  });
}
