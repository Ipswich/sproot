import { assert } from "chai";
import { Knex, knex } from "knex";
import * as sinon from "sinon";
import { getKnexConfigForEnvironment } from "../../knexfile";
import {
  getKnexConnectionAsync,
  refreshCollationVersionsAsync,
  updateExtensionsAsync,
} from "../KnexUtilities";

type RawMethod = (this: Knex.Client, ...args: unknown[]) => unknown;

/** Replaces each `ALTER EXTENSION` query with `handler`, and runs every other query as usual. */
function stubExtensionUpdates(handler: (sql: string) => Promise<unknown>) {
  const originalRaw = knex.Client.prototype.raw as RawMethod;
  return sinon.stub(knex.Client.prototype, "raw").callsFake(function (
    this: Knex.Client,
    ...args: unknown[]
  ) {
    const sql = args[0];
    if (typeof sql === "string" && sql.startsWith("ALTER EXTENSION")) {
      return handler(sql);
    }
    return originalRaw.apply(this, args);
  });
}

type CollationRow = {
  datname: string;
  collate: string;
  recorded_version: string;
  actual_version: string | null;
};

/**
 * Answers the collation version query with `databases`, replaces each `ALTER DATABASE` query with
 * `alter` and each `ALTER EXTENSION` query with `updateExtension`, and runs every other query as
 * usual.
 */
function stubCollationQueries(
  databases: CollationRow[],
  alter: () => Promise<unknown> = () => Promise.resolve(),
  updateExtension: () => Promise<unknown> = () => Promise.resolve(),
) {
  const originalRaw = knex.Client.prototype.raw as RawMethod;
  return sinon.stub(knex.Client.prototype, "raw").callsFake(function (
    this: Knex.Client,
    ...args: unknown[]
  ) {
    const sql = String(args[0]);
    if (sql.includes("pg_database_collation_actual_version")) {
      return Promise.resolve({ rows: databases });
    }
    if (sql.startsWith("ALTER DATABASE")) {
      return alter();
    }
    if (sql.startsWith("ALTER EXTENSION")) {
      return updateExtension();
    }
    return originalRaw.apply(this, args);
  });
}

/** Lists each extension update and collation query with the database it ran on, in order. */
function startupQueries(rawStub: sinon.SinonStub): string[] {
  return rawStub.getCalls().flatMap((call) => {
    const client = call.thisValue as Knex.Client;
    const database = String((client.config.connection as Record<string, unknown>)["database"]);
    const sql = String(call.args[0]);
    if (sql.startsWith("ALTER EXTENSION")) {
      return [`${database}: ${sql}`];
    }
    if (sql.includes("pg_database_collation_actual_version")) {
      return [`${database}: collation query`];
    }
    return [];
  });
}

function refreshedDatabases(rawStub: sinon.SinonStub): unknown[] {
  return rawStub
    .getCalls()
    .filter((call) => String(call.args[0]).startsWith("ALTER DATABASE"))
    .map((call) => (call.args[1] as unknown[])[0]);
}

describe("KnexUtilities", () => {
  describe("getKnexConnectionAsync", () => {
    const originalEnvironment = process.env;
    let destroySpy: sinon.SinonSpy;

    beforeEach(() => {
      process.env = { ...originalEnvironment };
      process.env["NODE_ENV"] = "test";
      process.env["DATABASE_HOST"] = "127.0.0.1";
      // Port 1 refuses connections immediately.
      process.env["DATABASE_PORT"] = "1";
      destroySpy = sinon.spy(knex.Client.prototype, "destroy");
    });

    afterEach(() => {
      sinon.restore();
      process.env = originalEnvironment;
    });

    it("destroys the connection pool when migrations fail", async () => {
      stubExtensionUpdates(() => Promise.resolve());

      const error = await getKnexConnectionAsync({
        ensureDatabase: false,
        runMigrations: true,
        runSeeds: false,
      }).catch((e: unknown) => e);

      assert.instanceOf(error, Error);
      // One for each extension update connection, then one for the migration pool.
      assert.equal(destroySpy.callCount, 3);
    });

    it("updates the extensions before running migrations", async () => {
      const rawStub = stubExtensionUpdates(() => Promise.resolve());

      await getKnexConnectionAsync({
        ensureDatabase: false,
        runMigrations: true,
        runSeeds: false,
      }).catch(() => undefined);

      assert.isTrue(rawStub.calledWith("ALTER EXTENSION timescaledb UPDATE;"));
    });

    it("does not update the extensions without migrations", async () => {
      const rawStub = stubExtensionUpdates(() => Promise.resolve());

      const connection = await getKnexConnectionAsync({
        ensureDatabase: false,
        runMigrations: false,
        runSeeds: false,
      });
      await connection.destroy();

      assert.isFalse(rawStub.calledWith("ALTER EXTENSION timescaledb UPDATE;"));
    });

    it("returns an open connection when there is nothing to run", async () => {
      const connection = await getKnexConnectionAsync({
        ensureDatabase: false,
        runMigrations: false,
        runSeeds: false,
      });

      assert.isTrue(destroySpy.notCalled);
      await connection.destroy();
    });

    it("refreshes collation versions before creating the database", async () => {
      const rawStub = stubCollationQueries([
        {
          datname: "template1",
          collate: "en_US.utf8",
          recorded_version: "2.36",
          actual_version: "2.41",
        },
      ]);

      const error = await getKnexConnectionAsync({
        ensureDatabase: true,
        runMigrations: false,
        runSeeds: false,
      }).catch((e: unknown) => e);

      assert.deepEqual(refreshedDatabases(rawStub), ["template1"]);
      // The database check after the refresh cannot connect.
      assert.instanceOf(error, Error);
    });

    it("updates the admin database's extensions before reading it", async () => {
      const rawStub = stubCollationQueries([]);

      await getKnexConnectionAsync({
        ensureDatabase: true,
        runMigrations: false,
        runSeeds: false,
      }).catch(() => undefined);

      assert.deepEqual(startupQueries(rawStub), [
        "postgres: ALTER EXTENSION timescaledb UPDATE;",
        "postgres: ALTER EXTENSION timescaledb_toolkit UPDATE;",
        "postgres: collation query",
      ]);
    });

    it("stops before reading the admin database when its extension update fails", async () => {
      const rawStub = stubCollationQueries([], undefined, () =>
        Promise.reject(Object.assign(new Error("permission denied"), { code: "42501" })),
      );

      const error = await getKnexConnectionAsync({
        ensureDatabase: true,
        runMigrations: false,
        runSeeds: false,
      }).catch((e: unknown) => e);

      assert.instanceOf(error, Error);
      assert.equal((error as Error).message, "permission denied");
      assert.deepEqual(startupQueries(rawStub), ["postgres: ALTER EXTENSION timescaledb UPDATE;"]);
    });

    it("does not update the admin database's extensions without ensuring the database", async () => {
      const rawStub = stubExtensionUpdates(() => Promise.resolve());

      await getKnexConnectionAsync({
        ensureDatabase: false,
        runMigrations: true,
        runSeeds: false,
      }).catch(() => undefined);

      assert.isTrue(startupQueries(rawStub).every((query) => !query.startsWith("postgres:")));
    });

    it("does not refresh collation versions without ensuring the database", async () => {
      const rawStub = stubCollationQueries([
        {
          datname: "template1",
          collate: "en_US.utf8",
          recorded_version: "2.36",
          actual_version: "2.41",
        },
      ]);

      const connection = await getKnexConnectionAsync({
        ensureDatabase: false,
        runMigrations: false,
        runSeeds: false,
      });
      await connection.destroy();

      assert.isTrue(
        rawStub.getCalls().every((call) => !String(call.args[0]).includes("pg_database")),
      );
    });

    describe("with a startup trace", () => {
      function recordingStartup() {
        const steps: string[] = [];
        return {
          steps,
          stepAsync<T>(step: string, fn: () => T | Promise<T>): Promise<T> {
            steps.push(step);
            return Promise.resolve(fn());
          },
        };
      }

      it("records the extension updates and migrations as startup steps", async () => {
        stubExtensionUpdates(() => Promise.resolve());
        const startup = recordingStartup();

        const error = await getKnexConnectionAsync({
          ensureDatabase: false,
          runMigrations: true,
          runSeeds: false,
          startup,
        }).catch((e: unknown) => e);

        assert.instanceOf(error, Error);
        assert.deepEqual(startup.steps, ["extension updates", "migrations"]);
      });

      it("records the admin extension updates, collation refresh and database creation as startup steps", async () => {
        stubCollationQueries([]);
        const startup = recordingStartup();

        const error = await getKnexConnectionAsync({
          ensureDatabase: true,
          runMigrations: false,
          runSeeds: false,
          startup,
        }).catch((e: unknown) => e);

        // The database check cannot connect.
        assert.instanceOf(error, Error);
        assert.deepEqual(startup.steps, [
          "admin extension updates",
          "collation refresh",
          "database creation",
        ]);
      });

      it("records no step when there is nothing to run", async () => {
        const startup = recordingStartup();

        const connection = await getKnexConnectionAsync({
          ensureDatabase: false,
          runMigrations: false,
          runSeeds: false,
          startup,
        });
        await connection.destroy();

        assert.isEmpty(startup.steps);
      });
    });

    it("rejects an unknown environment", async () => {
      process.env["NODE_ENV"] = "unknown";

      const error = await getKnexConnectionAsync().catch((e: unknown) => e);

      assert.instanceOf(error, Error);
      assert.include((error as Error).message, "Invalid NODE_ENV");
    });
  });

  describe("updateExtensionsAsync", () => {
    const config = getKnexConfigForEnvironment("test")!;
    let destroySpy: sinon.SinonSpy;

    beforeEach(() => {
      destroySpy = sinon.spy(knex.Client.prototype, "destroy");
    });

    afterEach(() => {
      sinon.restore();
    });

    it("updates each extension on a connection of its own", async () => {
      const rawStub = stubExtensionUpdates(() => Promise.resolve());

      await updateExtensionsAsync(config);

      const updates = rawStub
        .getCalls()
        .filter((call) => String(call.args[0]).startsWith("ALTER EXTENSION"));
      assert.deepEqual(
        updates.map((call) => call.args[0]),
        ["ALTER EXTENSION timescaledb UPDATE;", "ALTER EXTENSION timescaledb_toolkit UPDATE;"],
      );
      assert.notStrictEqual(updates[0]!.thisValue, updates[1]!.thisValue);
      assert.isTrue(destroySpy.calledTwice);
    });

    it("skips an extension that is not installed", async () => {
      stubExtensionUpdates(() => Promise.reject(Object.assign(new Error(), { code: "42704" })));

      await updateExtensionsAsync(config);

      assert.isTrue(destroySpy.calledTwice);
    });

    it("rethrows any other error and closes the connection", async () => {
      stubExtensionUpdates(() =>
        Promise.reject(Object.assign(new Error("permission denied"), { code: "42501" })),
      );

      const error = await updateExtensionsAsync(config).catch((e: unknown) => e);

      assert.instanceOf(error, Error);
      assert.equal((error as Error).message, "permission denied");
      assert.isTrue(destroySpy.calledOnce);
    });
  });

  describe("refreshCollationVersionsAsync", () => {
    const config = getKnexConfigForEnvironment("test")!;
    let destroySpy: sinon.SinonSpy;

    beforeEach(() => {
      destroySpy = sinon.spy(knex.Client.prototype, "destroy");
    });

    afterEach(() => {
      sinon.restore();
    });

    it("refreshes each database recorded under a glibc version with the same sort order", async () => {
      const rawStub = stubCollationQueries([
        {
          datname: "template1",
          collate: "en_US.utf8",
          recorded_version: "2.36",
          actual_version: "2.41",
        },
        {
          datname: "sproot",
          collate: "en_US.utf8",
          recorded_version: "2.36",
          actual_version: "2.41",
        },
      ]);

      await refreshCollationVersionsAsync(config);

      assert.deepEqual(refreshedDatabases(rawStub), ["template1", "sproot"]);
      assert.isTrue(destroySpy.calledOnce);
    });

    it("leaves databases whose sort order may have changed or that are up to date", async () => {
      const rawStub = stubCollationQueries([
        {
          datname: "older",
          collate: "en_US.utf8",
          recorded_version: "2.28",
          actual_version: "2.41",
        },
        {
          datname: "newer",
          collate: "en_US.utf8",
          recorded_version: "2.36",
          actual_version: "2.42",
        },
        {
          datname: "locale",
          collate: "de_DE.utf8",
          recorded_version: "2.36",
          actual_version: "2.41",
        },
        {
          datname: "current",
          collate: "en_US.utf8",
          recorded_version: "2.41",
          actual_version: "2.41",
        },
        {
          datname: "unknown",
          collate: "en_US.utf8",
          recorded_version: "2.36",
          actual_version: null,
        },
      ]);

      await refreshCollationVersionsAsync(config);

      assert.deepEqual(refreshedDatabases(rawStub), []);
      assert.isTrue(destroySpy.calledOnce);
    });

    it("rethrows a failed refresh and closes the connection", async () => {
      stubCollationQueries(
        [
          {
            datname: "sproot",
            collate: "en_US.utf8",
            recorded_version: "2.36",
            actual_version: "2.41",
          },
        ],
        () => Promise.reject(new Error("must be owner of database sproot")),
      );

      const error = await refreshCollationVersionsAsync(config).catch((e: unknown) => e);

      assert.instanceOf(error, Error);
      assert.equal((error as Error).message, "must be owner of database sproot");
      assert.isTrue(destroySpy.calledOnce);
    });
  });
});
