import { assert } from "chai";
import { Knex } from "knex";
import * as sinon from "sinon";
import * as winston from "winston";
import { SystemRepository } from "../SystemRepository";

const AGGREGATE_TABLES = [
  "sensor_data_5m",
  "sensor_data_1h",
  "sensor_data_1d",
  "output_data_5m",
  "output_data_1h",
  "output_data_1d",
  "output_power_5m",
  "output_power_1h",
  "output_power_1d",
];

function createLockError(): Error & { code: string } {
  return Object.assign(new Error("due to a concurrent refresh"), { code: "55P03" });
}

function createConnection(oldest: Date | null, raw: sinon.SinonStub): Knex {
  const connection = () => ({ min: sinon.stub().resolves([{ oldest }]) });
  return Object.assign(connection, { raw }) as unknown as Knex;
}

function createLogger() {
  return { info: sinon.stub(), error: sinon.stub() };
}

describe("SystemRepository", () => {
  describe("getPostgresIoAsync", () => {
    const io = [{ object: "wal", readBytes: 0, writtenBytes: 512 }];

    function createVersionedRaw(version: number) {
      const raw = sinon.stub().resolves({ rows: io });
      return raw.onFirstCall().resolves({ rows: [{ version }] });
    }

    for (const [version, column] of [
      [160004, "op_bytes"],
      [170000, "op_bytes"],
      [180000, "read_bytes"],
    ] as const) {
      it(`reads ${column} on version ${version}`, async () => {
        const raw = createVersionedRaw(version);
        const repository = new SystemRepository(createConnection(null, raw));

        assert.deepEqual(await repository.getPostgresIoAsync(), io);
        assert.include(raw.secondCall.args[0], column);
      });
    }

    it("reports nothing before version 16", async () => {
      const raw = createVersionedRaw(150008);
      const repository = new SystemRepository(createConnection(null, raw));

      assert.deepEqual(await repository.getPostgresIoAsync(), []);
      sinon.assert.calledOnce(raw);
    });
  });

  describe("refreshAllAggregateTablesAsync", () => {
    let clock: sinon.SinonFakeTimers;

    beforeEach(() => {
      clock = sinon.useFakeTimers({ now: new Date(2026, 11, 12, 12, 0, 0), toFake: ["Date"] });
    });

    afterEach(() => {
      clock.restore();
      sinon.restore();
    });

    it("refreshes each aggregate from its oldest row in monthly windows", async () => {
      const raw = sinon.stub().resolves();
      const logger = createLogger();
      const repository = new SystemRepository(
        createConnection(new Date(2026, 10, 20, 8, 0, 0), raw),
      );

      await repository.refreshAllAggregateTablesAsync(logger as unknown as winston.Logger);

      assert.equal(raw.callCount, AGGREGATE_TABLES.length * 2);
      assert.deepEqual(raw.firstCall.args[1], [
        "sensor_data_5m",
        new Date("2026-12-01T00:00:00Z"),
        new Date(2026, 11, 12, 12, 0, 0),
      ]);
      assert.deepEqual(raw.secondCall.args[1], [
        "sensor_data_5m",
        new Date(2026, 10, 20, 8, 0, 0),
        new Date("2026-12-01T00:00:00Z"),
      ]);
      assert.deepEqual(
        raw.getCalls().map((call) => call.args[1][0]),
        AGGREGATE_TABLES.flatMap((table) => [table, table]),
      );
      assert.isTrue(
        logger.info.calledWith(
          `Refreshed sensor_data_5m: ${new Date(2026, 10, 20, 8).toISOString()} to ${new Date(2026, 11, 12, 12).toISOString()}`,
        ),
      );
      assert.isTrue(logger.error.notCalled);
    });

    it("splits its windows at midnight UTC, whatever the server's time zone", async () => {
      const originalTimeZone = process.env["TZ"];
      process.env["TZ"] = "America/Los_Angeles";
      try {
        const oldest = new Date("2026-10-20T08:00:00Z");
        const raw = sinon.stub().resolves();
        const repository = new SystemRepository(createConnection(oldest, raw));

        await repository.refreshAllAggregateTablesAsync(
          createLogger() as unknown as winston.Logger,
        );

        const windows = raw
          .getCalls()
          .map((call) => call.args[1])
          .filter(([table]) => table === "sensor_data_1d")
          .map(([, windowStart, windowEnd]) => [windowStart, windowEnd]);
        assert.deepEqual(windows, [
          [new Date("2026-12-01T00:00:00Z"), new Date()],
          [new Date("2026-11-01T00:00:00Z"), new Date("2026-12-01T00:00:00Z")],
          [oldest, new Date("2026-11-01T00:00:00Z")],
        ]);
      } finally {
        if (originalTimeZone === undefined) {
          delete process.env["TZ"];
        } else {
          process.env["TZ"] = originalTimeZone;
        }
      }
    });

    it("retries a window while a concurrent refresh holds the lock", async () => {
      const raw = sinon.stub().resolves();
      raw.onFirstCall().rejects(createLockError());
      raw.onSecondCall().rejects(createLockError());
      const logger = createLogger();
      const repository = new SystemRepository(
        createConnection(new Date(2026, 11, 5, 0, 0, 0), raw),
        { retryDelayMs: 0 },
      );

      await repository.refreshAllAggregateTablesAsync(logger as unknown as winston.Logger);

      assert.equal(raw.callCount, AGGREGATE_TABLES.length + 2);
      assert.isTrue(logger.error.notCalled);
      assert.isTrue(
        logger.info.calledWith(
          `Refreshed sensor_data_5m: ${new Date(2026, 11, 5, 0).toISOString()} to ${new Date(2026, 11, 12, 12).toISOString()}`,
        ),
      );
    });

    it("logs a window that fails and carries on with the other aggregates", async () => {
      const failure = Object.assign(new Error("relation does not exist"), { code: "42P01" });
      const raw = sinon.stub().resolves();
      raw.onFirstCall().rejects(failure);
      const logger = createLogger();
      const repository = new SystemRepository(
        createConnection(new Date(2026, 11, 5, 0, 0, 0), raw),
        { retryDelayMs: 0 },
      );

      await repository.refreshAllAggregateTablesAsync(logger as unknown as winston.Logger);

      assert.equal(raw.callCount, AGGREGATE_TABLES.length);
      assert.isTrue(
        logger.error.calledWith("Failed to refresh aggregate chunk", {
          "sproot.database.table": "sensor_data_5m",
          "sproot.database.window.start": new Date(2026, 11, 5, 0).toISOString(),
          "sproot.database.window.end": new Date(2026, 11, 12, 12).toISOString(),
          err: failure,
        }),
      );
      assert.isFalse(logger.info.calledWithMatch(/^Refreshed sensor_data_5m/));
      assert.isTrue(logger.info.calledWithMatch(/^Refreshed sensor_data_1h/));
    });

    it("gives up on a window after the maximum number of attempts", async () => {
      const raw = sinon.stub().resolves();
      raw.onCall(0).rejects(createLockError());
      raw.onCall(1).rejects(createLockError());
      const logger = createLogger();
      const repository = new SystemRepository(
        createConnection(new Date(2026, 11, 5, 0, 0, 0), raw),
        { maxAttempts: 2, retryDelayMs: 0 },
      );

      await repository.refreshAllAggregateTablesAsync(logger as unknown as winston.Logger);

      assert.isTrue(logger.error.calledOnce);
      assert.equal((logger.error.firstCall.args[1] as { err: { code: string } }).err.code, "55P03");
      assert.equal(raw.callCount, AGGREGATE_TABLES.length + 1);
    });

    it("skips aggregates whose raw table has no rows", async () => {
      const raw = sinon.stub().resolves();
      const logger = createLogger();
      const repository = new SystemRepository(createConnection(null, raw));

      await repository.refreshAllAggregateTablesAsync(logger as unknown as winston.Logger);

      assert.isTrue(raw.notCalled);
      assert.isTrue(logger.info.calledWith("Aggregate table refresh complete"));
    });
  });
});
