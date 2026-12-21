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

const LIVE_DATABASE = `sproot-backup-swap-${process.pid}`;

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

/** Swaps a scratch database, with a hook that runs right before the databases are renamed. */
class ScratchSwapRepository extends SystemRepository {
  beforeSwapAsync: () => Promise<void> = async () => {};

  constructor() {
    super({ client: { database: () => LIVE_DATABASE } } as unknown as Knex);
  }

  protected override async swapDatabasesAsync(
    ...args: Parameters<SystemRepository["swapDatabasesAsync"]>
  ): Promise<void> {
    await this.beforeSwapAsync();
    return super.swapDatabasesAsync(...args);
  }
}

function connectTo(databaseName: string): Knex {
  const config = getKnexConfigForEnvironment("test")!;
  return knex({
    ...config,
    connection: {
      ...(config.connection as Knex.StaticConnectionConfig),
      database: databaseName,
    },
  });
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

    const restored = connectTo(RESTORED_DATABASE);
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

  describe("swapping it with the live database", () => {
    let swapRepository: ScratchSwapRepository;

    beforeEach(async () => {
      swapRepository = new ScratchSwapRepository();
      await connection.raw("CREATE DATABASE ??", [LIVE_DATABASE]);
      await withDatabaseAsync(LIVE_DATABASE, (live) =>
        live.schema.createTable("original_marker", (table) => table.increments("id")),
      );
    });

    afterEach(async () => {
      for (const suffix of ["", "-restore", "-old"]) {
        await connection.raw("DROP DATABASE IF EXISTS ?? WITH (FORCE)", [LIVE_DATABASE + suffix]);
      }
    });

    async function withDatabaseAsync<T>(
      databaseName: string,
      runAsync: (database: Knex) => PromiseLike<T>,
    ): Promise<T> {
      const database = connectTo(databaseName);
      try {
        return await runAsync(database);
      } finally {
        await database.destroy();
      }
    }

    function isOriginalAsync(databaseName: string): Promise<boolean> {
      return withDatabaseAsync(databaseName, (database) =>
        database.schema.hasTable("original_marker"),
      );
    }

    async function getDatabaseNamesAsync(): Promise<string[]> {
      return await connection("pg_database")
        .whereLike("datname", `${LIVE_DATABASE}%`)
        .orderBy("datname")
        .pluck("datname");
    }

    it("puts the restored database in place and keeps the previous one", async () => {
      await swapRepository.swapRestoreDatabaseAsync(...getConnectionArguments(), file, logger);

      assert.deepEqual(await getDatabaseNamesAsync(), [LIVE_DATABASE, `${LIVE_DATABASE}-old`]);
      assert.isFalse(await isOriginalAsync(LIVE_DATABASE));
      assert.isTrue(await isOriginalAsync(`${LIVE_DATABASE}-old`));
    });

    it("keeps the live database when the restored one cannot be renamed", async () => {
      const session = connectTo(`${LIVE_DATABASE}-restore`);
      swapRepository.beforeSwapAsync = async () => {
        await session.raw("SELECT 1");
      };

      let error: unknown;
      try {
        await swapRepository
          .swapRestoreDatabaseAsync(...getConnectionArguments(), file, logger)
          .catch((e) => (error = e));
      } finally {
        await session.destroy();
      }

      assert.match((error as Error).message, /is being accessed by other users/);
      assert.isTrue(await isOriginalAsync(LIVE_DATABASE));
      assert.notInclude(await getDatabaseNamesAsync(), `${LIVE_DATABASE}-old`);
    });

    it("never drops the previous database when cleaning up", async () => {
      swapRepository.beforeSwapAsync = async () => {
        await connection.raw("ALTER DATABASE ?? RENAME TO ??", [
          LIVE_DATABASE,
          `${LIVE_DATABASE}-old`,
        ]);
      };

      let error: unknown;
      await swapRepository
        .swapRestoreDatabaseAsync(...getConnectionArguments(), file, logger)
        .catch((e) => (error = e));

      assert.instanceOf(error, Error);
      assert.deepEqual(await getDatabaseNamesAsync(), [`${LIVE_DATABASE}-old`]);
      assert.isTrue(await isOriginalAsync(`${LIVE_DATABASE}-old`));
    });
  });
});
