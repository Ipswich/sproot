import type { Knex } from "knex";

/**
 * Gives users an id and a role, and adds `user_sessions`.
 *
 * Existing rows are deleted: they could only come from the DEFAULT_USER variables of some earlier
 * start, so keeping them could leave an account whose password is no longer known. The server
 * creates the default user again when it finds no users.
 */
export async function up(knex: Knex): Promise<void> {
  await knex("users").delete();
  await knex.schema.alterTable("users", (table) => {
    table.dropPrimary();
  });
  await knex.schema.alterTable("users", (table) => {
    table.increments("id").primary();
    table.string("role", 16).notNullable().checkIn(["viewer", "operator", "admin"], "users_role");
    table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.setNullable("email");
  });
  await knex.raw("CREATE UNIQUE INDEX users_username_unique ON users (lower(username))");

  await knex.schema.createTable("user_sessions", (table) => {
    table.string("token_hash", 64).primary();
    table.integer("user_id").notNullable().references("users.id").onDelete("CASCADE");
    table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp("expires_at", { useTz: true }).notNullable();
    table.index("user_id");
    table.index("expires_at");
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable("user_sessions");
  await knex.raw("DROP INDEX users_username_unique");
  await knex("users").whereNull("email").update({ email: "" });
  await knex.schema.alterTable("users", (table) => {
    table.dropPrimary();
    table.dropColumns("id", "role", "created_at");
    table.dropNullable("email");
  });
  await knex.schema.alterTable("users", (table) => {
    table.primary(["username"]);
  });
}
