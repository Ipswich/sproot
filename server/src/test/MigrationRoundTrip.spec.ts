import { assert } from "chai";
import knex, { Knex } from "knex";
import { getKnexConfigForEnvironment } from "../knexfile";

const SCRATCH_DATABASE = `sproot-migration-round-trip-${process.pid}`;
const KNEX_TABLES = ["knex_migrations", "knex_migrations_lock"];
const IRREVERSIBLE_MIGRATION = "20260428010000_timescale-history.ts";

type SchemaSnapshot = Record<string, string[]>;

/**
 * Describes everything the migrations create in the public schema, as sorted text, so two
 * snapshots can be compared with deepEqual. Object ids and generated names that TimescaleDB
 * assigns afresh on each run are left out.
 */
async function snapshotSchemaAsync(connection: Knex): Promise<SchemaSnapshot> {
  const queries: Record<string, string> = {
    tables: `
      SELECT c.relname || ' ' || c.relkind::text AS item
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm')`,
    columns: `
      SELECT table_name || '.' || column_name || ' ' || data_type
        || ' nullable=' || is_nullable
        || ' length=' || coalesce(character_maximum_length::text, '-')
        || ' default=' || coalesce(column_default, '-') AS item
      FROM information_schema.columns WHERE table_schema = 'public'`,
    indexes: `SELECT indexdef AS item FROM pg_indexes WHERE schemaname = 'public'`,
    constraints: `
      SELECT conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid) AS item
      FROM pg_constraint
      WHERE connamespace = 'public'::regnamespace`,
    triggers: `
      SELECT pg_get_triggerdef(t.oid) AS item
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal`,
    functions: `
      SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS item
      FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace
        AND NOT EXISTS (
          SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e'
        )`,
    types: `
      SELECT t.typname || ' ' || coalesce(
        (SELECT string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder)
         FROM pg_enum e WHERE e.enumtypid = t.oid), '') AS item
      FROM pg_type t
      WHERE t.typnamespace = 'public'::regnamespace AND t.typtype IN ('e', 'd')`,
    sequences: `SELECT sequencename AS item FROM pg_sequences WHERE schemaname = 'public'`,
    hypertables: `
      SELECT d.hypertable_name || ' ' || d.column_name || ' ' || coalesce(d.time_interval::text, '-')
        AS item
      FROM timescaledb_information.dimensions d
      WHERE d.hypertable_schema = 'public'`,
    continuousAggregates: `
      SELECT view_name || ' materialized_only=' || materialized_only || ' ' || view_definition AS item
      FROM timescaledb_information.continuous_aggregates
      WHERE view_schema = 'public'`,
    jobs: `
      SELECT j.proc_name || ' ' || j.hypertable_name || ' ' || j.schedule_interval || ' '
        || (j.config - 'hypertable_id' - 'mat_hypertable_id')::text AS item
      FROM timescaledb_information.jobs j
      WHERE j.hypertable_schema = 'public'`,
  };

  const hasTimescale =
    (await connection("pg_extension").where("extname", "timescaledb").first()) != null;
  const snapshot: SchemaSnapshot = {};
  for (const [name, sql] of Object.entries(queries)) {
    if (!hasTimescale && ["hypertables", "continuousAggregates", "jobs"].includes(name)) {
      snapshot[name] = [];
      continue;
    }
    const result = await connection.raw<{ rows: { item: string }[] }>(sql);
    snapshot[name] = result.rows
      .map((row) => row.item)
      .filter((item) => !KNEX_TABLES.some((table) => item.includes(table)))
      .sort();
  }
  return snapshot;
}

/**
 * Unschedules the database's TimescaleDB jobs and waits for any run in progress, so the background
 * scheduler cannot refresh a continuous aggregate while a migration drops it.
 */
async function pauseBackgroundJobsAsync(connection: Knex): Promise<void> {
  if ((await connection("pg_extension").where("extname", "timescaledb").first()) == null) {
    return;
  }
  await connection.raw(
    `SELECT alter_job(job_id, scheduled => false)
     FROM timescaledb_information.jobs WHERE job_id >= 1000 AND scheduled`,
  );
  for (let attempt = 0; attempt < 600; attempt++) {
    const result = await connection.raw<{ rows: { running: number }[] }>(
      `SELECT count(*)::int AS running
       FROM timescaledb_information.job_stats WHERE job_status = 'Running'`,
    );
    if (result.rows[0]!.running === 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("TimescaleDB jobs were still running after 60 seconds");
}

describe("Migration round trip", function () {
  this.timeout(120000);

  let adminConnection: Knex;
  let scratchConnection: Knex | undefined;
  let migrationNames: string[];

  async function dropScratchDatabaseAsync(): Promise<void> {
    await adminConnection.raw(`DROP DATABASE IF EXISTS "${SCRATCH_DATABASE}" WITH (FORCE)`);
  }

  before(async () => {
    const testConfig = getKnexConfigForEnvironment("test")!;
    const connection = testConfig.connection as Knex.StaticConnectionConfig;
    adminConnection = knex({
      ...testConfig,
      pool: { min: 0, max: 1 },
      connection: { ...connection, database: "postgres" },
    });
    await dropScratchDatabaseAsync();
    await adminConnection.raw(`CREATE DATABASE "${SCRATCH_DATABASE}"`);

    scratchConnection = knex({
      ...testConfig,
      pool: { min: 0, max: 2 },
      connection: { ...connection, database: SCRATCH_DATABASE },
    });
    const [, pending] = (await scratchConnection.migrate.list()) as [unknown, { file: string }[]];
    migrationNames = pending.map((migration) => migration.file);
  });

  after(async () => {
    await scratchConnection?.destroy();
    if (adminConnection) {
      await dropScratchDatabaseAsync();
      await adminConnection.destroy();
    }
  });

  it("rolls each migration after the irreversible one back to the schema it started from, then migrates up again", async () => {
    const db = scratchConnection!;
    const irreversibleIndex = migrationNames.indexOf(IRREVERSIBLE_MIGRATION);
    assert.isAtLeast(irreversibleIndex, 0, `${IRREVERSIBLE_MIGRATION} is not a migration`);

    const snapshots: SchemaSnapshot[] = [await snapshotSchemaAsync(db)];
    for (let index = 0; index < migrationNames.length; index++) {
      await db.migrate.up();
      await pauseBackgroundJobsAsync(db);
      snapshots.push(await snapshotSchemaAsync(db));
    }

    const rollbackDifferences: Record<string, ReturnType<typeof diffSnapshots>> = {};
    for (let index = migrationNames.length - 1; index > irreversibleIndex; index--) {
      await db.migrate.down();
      await pauseBackgroundJobsAsync(db);
      const difference = diffSnapshots(snapshots[index]!, await snapshotSchemaAsync(db));
      if (Object.keys(difference).length > 0) {
        rollbackDifferences[migrationNames[index]!] = difference;
      }
    }
    assert.deepEqual(
      rollbackDifferences,
      {},
      "These migrations did not roll back to the schema they started from",
    );

    await db.migrate.latest();
    await pauseBackgroundJobsAsync(db);
    assert.deepEqual(
      diffSnapshots(snapshots[migrationNames.length]!, await snapshotSchemaAsync(db)),
      {},
      "Migrating up again after rolling back produced a different schema",
    );
  });

  it("keeps output actions when output curves are rolled back, with a value of 0 for a curve", async () => {
    const db = scratchConnection!;
    await db.migrate.latest();
    await db("automations").insert({ id: 1, name: "Curves", operator: "or" });
    await db("outputs").insert({
      id: 1,
      model: "PCA9685",
      address: "0x40",
      name: "Lamp",
      color: "#ffffff",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
      automationTimeout: 0,
    });
    const action = { automation_id: 1, output_id: 1 };
    await db("output_actions").insert([
      { ...action, id: 1, value: 40 },
      { ...action, id: 2, curve: JSON.stringify({ input: "timeOfDay", points: [] }) },
    ]);

    while (await db.schema.hasColumn("output_actions", "curve")) {
      await db.migrate.down();
    }

    assert.deepEqual(await db("output_actions").select("id", "value").orderBy("id"), [
      { id: 1, value: 40 },
      { id: 2, value: 0 },
    ]);
    await db("automations").delete();
    await db("outputs").delete();
  });

  it("removes only the output conditions on power when their metric is rolled back", async () => {
    const db = scratchConnection!;
    await db.migrate.latest();
    await db("automations").insert({ id: 1, name: "Power", operator: "or" });
    await db("outputs").insert({
      id: 1,
      model: "TPLINK_SMART_PLUG",
      address: "192.0.2.1",
      name: "Pump",
      color: "#ffffff",
      pin: "0",
      isPwm: false,
      isInvertedPwm: false,
      automationTimeout: 0,
    });
    const condition = {
      automation_id: 1,
      output_id: 1,
      groupType: "allOf",
      operator: "less",
      comparisonValue: 5,
    };
    await db("output_conditions").insert([
      { ...condition, id: 1 },
      { ...condition, id: 2, metric: "watts" },
    ]);
    assert.deepEqual(await db("output_conditions").select("id", "metric").orderBy("id"), [
      { id: 1, metric: "value" },
      { id: 2, metric: "watts" },
    ]);

    while (await db.schema.hasColumn("output_conditions", "metric")) {
      await db.migrate.down();
    }

    assert.deepEqual(await db("output_conditions").select("id"), [{ id: 1 }]);
    await db("automations").delete();
    await db("outputs").delete();
  });

  it("names the sensors and outputs without a name, then refuses a blank one", async () => {
    const db = scratchConnection!;
    await db.migrate.latest();
    while ((await db("sensors").columnInfo("name")).nullable === false) {
      await db.migrate.down();
    }
    const sensor = { model: "BME280", address: "0x76", color: "#ffffff" };
    const output = {
      ...sensor,
      model: "PCA9685",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
      automationTimeout: 0,
    };
    const names = [null, "", "  ", "Bench", " Shelf "];
    const withNames = <T>(device: T) =>
      names.map((name, index) => ({ ...device, id: index + 1, name }));
    await db("sensors").insert(withNames(sensor));
    await db("outputs").insert(withNames(output));

    await db.migrate.latest();

    for (const [table, label, device] of [
      ["sensors", "Sensor", sensor],
      ["outputs", "Output", output],
    ] as const) {
      assert.deepEqual(await db(table).orderBy("id").pluck("name"), [
        `${label} 1`,
        `${label} 2`,
        `${label} 3`,
        "Bench",
        " Shelf ",
      ]);
      for (const name of [null, "", "  "]) {
        let insertError: unknown;
        try {
          await db(table).insert({ ...device, id: 9, name });
        } catch (error) {
          insertError = error;
        }
        assert.instanceOf(insertError, Error, `${table} accepted ${JSON.stringify(name)}`);
      }
      await db(table).delete();
    }
  });

  it("refuses to roll back the irreversible migration and leaves the schema as it was", async () => {
    const db = scratchConnection!;
    await db.migrate.latest();
    await pauseBackgroundJobsAsync(db);
    while (true) {
      const [completed] = (await db.migrate.list()) as [{ name: string }[], unknown];
      if (completed.at(-1)?.name === IRREVERSIBLE_MIGRATION) {
        break;
      }
      await db.migrate.down();
      await pauseBackgroundJobsAsync(db);
    }
    const before = await snapshotSchemaAsync(db);

    let rollbackError: unknown;
    try {
      await db.migrate.down();
    } catch (error) {
      rollbackError = error;
    }

    assert.instanceOf(rollbackError, Error);
    assert.include((rollbackError as Error).message, "cannot be rolled back");
    const [completed] = (await db.migrate.list()) as [{ name: string }[], unknown];
    assert.equal(completed.at(-1)?.name, IRREVERSIBLE_MIGRATION);
    assert.deepEqual(diffSnapshots(before, await snapshotSchemaAsync(db)), {});
    await db.migrate.latest();
  });
});

/** Lists, per category, the items only one of the snapshots has. */
function diffSnapshots(
  expected: SchemaSnapshot,
  actual: SchemaSnapshot,
): Record<string, { missing: string[]; unexpected: string[] }> {
  const differences: Record<string, { missing: string[]; unexpected: string[] }> = {};
  for (const category of Object.keys(expected)) {
    const expectedItems = expected[category] ?? [];
    const actualItems = actual[category] ?? [];
    const missing = expectedItems.filter((item) => !actualItems.includes(item));
    const unexpected = actualItems.filter((item) => !expectedItems.includes(item));
    if (missing.length > 0 || unexpected.length > 0) {
      differences[category] = { missing, unexpected };
    }
  }
  return differences;
}
