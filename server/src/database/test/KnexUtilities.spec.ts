import { assert } from "chai";
import { Knex, knex } from "knex";
import * as sinon from "sinon";
import { getKnexConfigForEnvironment } from "../../knexfile";
import { getKnexConnectionAsync, updateExtensionsAsync } from "../KnexUtilities";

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

describe("KnexUtilities", () => {
  describe("getKnexConnectionAsync", () => {
    const originalEnvironment = { ...process.env };
    let destroySpy: sinon.SinonSpy;

    beforeEach(() => {
      process.env["NODE_ENV"] = "test";
      process.env["DATABASE_HOST"] = "127.0.0.1";
      // Port 1 refuses connections immediately.
      process.env["DATABASE_PORT"] = "1";
      destroySpy = sinon.spy(knex.Client.prototype, "destroy");
    });

    afterEach(() => {
      sinon.restore();
      process.env = { ...originalEnvironment };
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
});
