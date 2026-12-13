import type { Knex } from "knex";

const QUEUE_TABLE = "history_purge_queue";
const QUEUE_FUNCTION = "queue_history_purge";

const HISTORY_LINKS = [
  {
    historyTable: "output_data",
    deviceColumn: "output_id",
    deviceTable: "outputs",
    foreignKey: "output_data_output_id_foreign",
    trigger: "outputs_queue_history_purge",
  },
  {
    historyTable: "sensor_data",
    deviceColumn: "sensor_id",
    deviceTable: "sensors",
    foreignKey: "sensor_data_sensor_id_foreign",
    trigger: "sensors_queue_history_purge",
  },
] as const;

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable(QUEUE_TABLE, (table) => {
    table.string("historyTable", 32).notNullable();
    table.integer("deviceId").notNullable();
    table.timestamp("queuedAt", { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp("purgedBefore", { useTz: true }).nullable();
    table.primary(["historyTable", "deviceId"]);
    table.check(
      `"historyTable" IN ('output_data', 'sensor_data')`,
      undefined,
      "history_purge_queue_table_check",
    );
  });

  await knex.raw(`
    CREATE OR REPLACE FUNCTION ${QUEUE_FUNCTION}() RETURNS trigger AS $$
    BEGIN
      INSERT INTO ${QUEUE_TABLE} ("historyTable", "deviceId")
      VALUES (TG_ARGV[0], OLD.id)
      ON CONFLICT ("historyTable", "deviceId")
      DO UPDATE SET "queuedAt" = NOW(), "purgedBefore" = NULL;
      RETURN OLD;
    END;
    $$ LANGUAGE plpgsql;
  `);

  for (const link of HISTORY_LINKS) {
    await knex.raw(
      `ALTER TABLE "${link.historyTable}" DROP CONSTRAINT IF EXISTS "${link.foreignKey}";`,
    );
    await knex.raw(`
      CREATE TRIGGER "${link.trigger}"
      AFTER DELETE ON "${link.deviceTable}"
      FOR EACH ROW EXECUTE FUNCTION ${QUEUE_FUNCTION}('${link.historyTable}');
    `);
  }
}

export async function down(knex: Knex): Promise<void> {
  for (const link of HISTORY_LINKS) {
    await knex.raw(`DROP TRIGGER IF EXISTS "${link.trigger}" ON "${link.deviceTable}";`);
    await knex.raw(`
      DELETE FROM "${link.historyTable}" h
      WHERE NOT EXISTS (SELECT 1 FROM "${link.deviceTable}" d WHERE d.id = h."${link.deviceColumn}");
    `);
    await knex.raw(`
      ALTER TABLE "${link.historyTable}"
      ADD CONSTRAINT "${link.foreignKey}"
      FOREIGN KEY ("${link.deviceColumn}") REFERENCES "${link.deviceTable}"(id)
      ON DELETE CASCADE ON UPDATE CASCADE;
    `);
  }

  await knex.raw(`DROP FUNCTION IF EXISTS ${QUEUE_FUNCTION}();`);
  await knex.schema.dropTableIfExists(QUEUE_TABLE);
}
