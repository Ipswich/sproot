import { assert } from "chai";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import knex, { Knex } from "knex";
import winston from "winston";
import { SystemRepository } from "../database/repositories/system/SystemRepository";
import { getKnexConfigForEnvironment } from "../knexfile";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { app } from "./setup";

const RESTORED_DATABASE = `sproot-backup-restore-${process.pid}`;

const logger = winston.createLogger({ silent: true });

function getConnectionArguments(): [host: string, port: number, user: string, password: string] {
  return [
    process.env["DATABASE_HOST"]!,
    parseInt(process.env["DATABASE_PORT"]!),
    process.env["DATABASE_USER"]!,
    process.env["DATABASE_PASSWORD"]!,
  ];
}

/** Restores as the app does, but into a scratch database that is never swapped with the live one. */
class ScratchRestoreRepository extends SystemRepository {
  async restoreToAsync(databaseName: string, file: string): Promise<void> {
    const connection = getConnectionArguments();
    await this.createDatabaseAsync(...connection, databaseName, logger);
    await this.restoreDatabaseArchiveAsync(...connection, file, databaseName, logger);
  }
}

/** Contents that must survive a restore. Readings the app saves after the backup are left out. */
async function readContentsAsync(connection: Knex, backedUpAt: Date) {
  const contents: Record<string, unknown> = {
    migrations: await connection("knex_migrations").pluck("name").orderBy("name"),
    settings: await connection("settings").select("key", "value").orderBy("key"),
    sensors: await connection("sensors").pluck("name").orderBy("id"),
    outputs: await connection("outputs").pluck("name").orderBy("id"),
    hypertables: await connection("timescaledb_information.hypertables")
      .pluck("hypertable_name")
      .where("hypertable_schema", "public")
      .orderBy("hypertable_name"),
    aggregates: await connection("timescaledb_information.continuous_aggregates")
      .pluck("view_name")
      .orderBy("view_name"),
  };
  for (const table of ["sensor_data", "output_data"]) {
    contents[table] = await connection(table).where("logTime", "<", backedUpAt).orderBy("id");
  }
  return contents;
}

describe("Backup archive", function () {
  this.timeout(60000);

  let directory: string;
  let file: string;
  let backedUpAt: Date;
  let connection: Knex;
  let repository: ScratchRestoreRepository;

  before(async () => {
    directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sproot-backup-test-"));
    file = path.join(directory, "backup.sproot");
    connection = app.get(DI_KEYS.KnexConnection);
    repository = new ScratchRestoreRepository(connection);
    backedUpAt = new Date();
    await repository.backupDatabaseAsync(...getConnectionArguments(), file, logger);
  });

  after(async () => {
    await connection.raw("DROP DATABASE IF EXISTS ?? WITH (FORCE)", [RESTORED_DATABASE]);
    await fs.promises.rm(directory, { recursive: true, force: true });
  });

  it("is a zstd archive", async () => {
    const { stdout: contents } = await promisify(execFile)("pg_restore", ["--list", file]);

    assert.match(contents, /Compression: zstd/);
  });

  it("restores the configuration and history it was made from", async () => {
    await repository.restoreToAsync(RESTORED_DATABASE, file);

    const config = getKnexConfigForEnvironment("test")!;
    const restored = knex({
      ...config,
      connection: {
        ...(config.connection as Knex.StaticConnectionConfig),
        database: RESTORED_DATABASE,
      },
    });
    try {
      const expected = await readContentsAsync(connection, backedUpAt);
      const actual = await readContentsAsync(restored, backedUpAt);

      assert.isNotEmpty(expected["sensor_data"]);
      assert.isNotEmpty(expected["output_data"]);
      assert.deepEqual(actual, expected);
    } finally {
      await restored.destroy();
    }
  });
});
