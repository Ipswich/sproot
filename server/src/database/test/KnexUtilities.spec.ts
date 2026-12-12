import { assert } from "chai";
import { knex } from "knex";
import * as sinon from "sinon";
import { getKnexConnectionAsync } from "../KnexUtilities";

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
      const error = await getKnexConnectionAsync({
        ensureDatabase: false,
        runMigrations: true,
        runSeeds: false,
      }).catch((e: unknown) => e);

      assert.instanceOf(error, Error);
      assert.isTrue(destroySpy.calledOnce);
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
});
