import type { Knex } from "knex";

const DEVICES = [
  { table: "sensors", label: "Sensor" },
  { table: "outputs", label: "Output" },
];

/** Gives sensors and outputs without a name one made from their id, and requires a name from then on. */
export async function up(knex: Knex): Promise<void> {
  for (const { table, label } of DEVICES) {
    await knex(table)
      .whereRaw("btrim(coalesce(name, '')) = ''")
      .update({ name: knex.raw("? || id", [`${label} `]) });
    await knex.schema.alterTable(table, (builder) => {
      builder.dropNullable("name");
      builder.check("btrim(name) <> ''", undefined, `${table}_name_check`);
    });
  }
}

/** Keeps the names that were filled in. */
export async function down(knex: Knex): Promise<void> {
  for (const { table } of DEVICES) {
    await knex.schema.alterTable(table, (builder) => {
      builder.dropChecks(`${table}_name_check`);
      builder.setNullable("name");
    });
  }
}
