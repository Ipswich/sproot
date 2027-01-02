import { assert } from "chai";
import { Knex } from "knex";
import * as sinon from "sinon";
import {
  pauseContinuousAggregatePoliciesAsync,
  refreshContinuousAggregateAsync,
} from "../ContinuousAggregateUtilities";

function createLockError(): Error & { code: string } {
  return Object.assign(
    new Error(
      'could not refresh continuous aggregate "sensor_data_5m" due to a concurrent refresh',
    ),
    { code: "55P03" },
  );
}

function createKnex(raw: sinon.SinonStub): Knex {
  return { raw } as unknown as Knex;
}

describe("ContinuousAggregateUtilities", () => {
  describe("pauseContinuousAggregatePoliciesAsync", () => {
    it("unschedules every continuous aggregate refresh policy", async () => {
      const raw = sinon.stub().resolves();

      await pauseContinuousAggregatePoliciesAsync(createKnex(raw));

      assert.isTrue(raw.calledOnce);
      const sql = raw.firstCall.args[0] as string;
      assert.include(sql, "alter_job(job_id, scheduled => false)");
      assert.include(sql, "proc_name = 'policy_refresh_continuous_aggregate'");
    });
  });

  describe("refreshContinuousAggregateAsync", () => {
    it("refreshes the whole aggregate once when it succeeds", async () => {
      const raw = sinon.stub().resolves();

      await refreshContinuousAggregateAsync(createKnex(raw), "sensor_data_5m");

      assert.isTrue(raw.calledOnce);
      assert.deepEqual(raw.firstCall.args, [
        "CALL refresh_continuous_aggregate(?, ?::timestamptz, ?::timestamptz);",
        ["sensor_data_5m", null, null],
      ]);
    });

    it("refreshes only the given window", async () => {
      const raw = sinon.stub().resolves();

      await refreshContinuousAggregateAsync(createKnex(raw), "sensor_data_1h", {
        windowStart: new Date("2026-11-01T00:00:00Z"),
        windowEnd: new Date("2026-12-01T00:00:00Z"),
      });

      assert.deepEqual(raw.firstCall.args[1], [
        "sensor_data_1h",
        new Date("2026-11-01T00:00:00Z"),
        new Date("2026-12-01T00:00:00Z"),
      ]);
    });

    it("retries while a concurrent refresh holds the lock", async () => {
      const raw = sinon.stub();
      raw.onFirstCall().rejects(createLockError());
      raw.onSecondCall().rejects(createLockError());
      raw.onThirdCall().resolves();

      await refreshContinuousAggregateAsync(createKnex(raw), "output_data_1h", {
        retryDelayMs: 0,
      });

      assert.equal(raw.callCount, 3);
    });

    it("rethrows other errors without retrying", async () => {
      const otherError = Object.assign(new Error("relation does not exist"), { code: "42P01" });
      const raw = sinon.stub().rejects(otherError);

      const error = await refreshContinuousAggregateAsync(createKnex(raw), "missing_view", {
        retryDelayMs: 0,
      }).catch((e: unknown) => e);

      assert.strictEqual(error, otherError);
      assert.isTrue(raw.calledOnce);
    });

    it("gives up after the maximum number of attempts", async () => {
      const raw = sinon.stub().rejects(createLockError());

      const error = await refreshContinuousAggregateAsync(createKnex(raw), "sensor_data_1d", {
        maxAttempts: 3,
        retryDelayMs: 0,
      }).catch((e: unknown) => e);

      assert.equal((error as { code?: string }).code, "55P03");
      assert.equal(raw.callCount, 3);
    });
  });
});
