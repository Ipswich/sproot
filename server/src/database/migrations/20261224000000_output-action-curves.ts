import type { Knex } from "knex";

const VALUE_OR_CURVE_CONSTRAINT = "output_actions_value_or_curve_check";

/** Lets an output action hold a curve in place of its fixed value. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("output_actions", (table) => {
    table.jsonb("curve").nullable();
    table.setNullable("value");
  });
  await knex.raw(`
    ALTER TABLE output_actions
    ADD CONSTRAINT ${VALUE_OR_CURVE_CONSTRAINT}
    CHECK (num_nonnulls(value, curve) = 1);
  `);
}

/** Actions with a curve become a fixed value of 0. */
export async function down(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE output_actions DROP CONSTRAINT ${VALUE_OR_CURVE_CONSTRAINT};`);
  await knex("output_actions").whereNull("value").update({ value: 0 });
  await knex.schema.alterTable("output_actions", (table) => {
    table.dropColumn("curve");
    table.dropNullable("value");
  });
}
