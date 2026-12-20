import { assert } from "chai";
import { Knex, knex as createKnex } from "knex";
import { app } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { getKnexConfigForEnvironment } from "../knexfile";
import { updateExtensionsAsync } from "../database/KnexUtilities";

const WITH_EXTENSIONS_DATABASE = `sproot-extensions-installed-${process.pid}`;
const WITHOUT_EXTENSIONS_DATABASE = `sproot-extensions-absent-${process.pid}`;
const SCRATCH_DATABASES = [WITH_EXTENSIONS_DATABASE, WITHOUT_EXTENSIONS_DATABASE];
const EXTENSIONS = ["timescaledb", "timescaledb_toolkit"];

type ExtensionVersion = { name: string; installed_version: string | null; default_version: string };

describe("Extension updates", function () {
  this.timeout(30000);

  let knex: Knex;

  const configFor = (database: string): Knex.Config => {
    const config = getKnexConfigForEnvironment("test")!;
    return {
      ...config,
      connection: { ...(config.connection as Record<string, unknown>), database },
    };
  };

  const withDatabaseAsync = async <T>(
    database: string,
    fn: (connection: Knex) => Promise<T>,
  ): Promise<T> => {
    const connection = createKnex(configFor(database));
    try {
      return await fn(connection);
    } finally {
      await connection.destroy();
    }
  };

  const getExtensionVersionsAsync = (database: string) =>
    withDatabaseAsync(database, (connection) =>
      connection<ExtensionVersion>("pg_available_extensions")
        .select("name", "installed_version", "default_version")
        .whereIn("name", EXTENSIONS)
        .orderBy("name"),
    );

  before(async () => {
    knex = app.get(DI_KEYS.KnexConnection);
    for (const database of SCRATCH_DATABASES) {
      await knex.raw("DROP DATABASE IF EXISTS ?? WITH (FORCE)", [database]);
      await knex.raw("CREATE DATABASE ??", [database]);
    }
    await withDatabaseAsync(WITH_EXTENSIONS_DATABASE, async (connection) => {
      for (const extension of EXTENSIONS) {
        await connection.raw("CREATE EXTENSION ??", [extension]);
      }
    });
  });

  after(async () => {
    for (const database of SCRATCH_DATABASES) {
      await knex.raw("DROP DATABASE IF EXISTS ?? WITH (FORCE)", [database]);
    }
  });

  it("leaves installed extensions at the version the Postgres image provides", async () => {
    await updateExtensionsAsync(configFor(WITH_EXTENSIONS_DATABASE));

    const versions = await getExtensionVersionsAsync(WITH_EXTENSIONS_DATABASE);
    assert.lengthOf(versions, EXTENSIONS.length);
    for (const version of versions) {
      assert.equal(version.installed_version, version.default_version, version.name);
    }
  });

  it("installs nothing in a database without the extensions", async () => {
    await updateExtensionsAsync(configFor(WITHOUT_EXTENSIONS_DATABASE));

    const versions = await getExtensionVersionsAsync(WITHOUT_EXTENSIONS_DATABASE);
    assert.deepEqual(
      versions.map((version) => version.installed_version),
      [null, null],
    );
  });

  it("rejects a database that does not exist", async () => {
    const error = await updateExtensionsAsync(
      configFor(`sproot-extensions-missing-${process.pid}`),
    ).catch((e: unknown) => e);

    assert.instanceOf(error, Error);
    assert.equal((error as { code?: string }).code, "3D000");
  });
});
