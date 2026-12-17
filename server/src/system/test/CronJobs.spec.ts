import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { createHistoryPurgeCronJob } from "../CronJobs";
import { HistoryPurgeService } from "../../history/HistoryPurgeService";
import { CRON_RUN_DURATION_METRIC, CRON_SKIPS_METRIC } from "../../telemetry/Metrics";
import { InMemoryTelemetry } from "../../telemetry/test/InMemoryTelemetry";

describe("CronJobs", () => {
  describe("createHistoryPurgeCronJob", () => {
    let clock: sinon.SinonFakeTimers;
    let logger: { warn: sinon.SinonStub; error: sinon.SinonStub };
    let purgeAsync: sinon.SinonStub;
    let telemetry: InMemoryTelemetry;

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
      clock = sinon.useFakeTimers({ now: new Date("2026-01-01T00:00:30Z") });
      logger = { warn: sinon.stub(), error: sinon.stub() };
      purgeAsync = sinon.stub();
    });

    afterEach(async () => {
      clock.restore();
      sinon.restore();
      await telemetry.unregisterAsync();
    });

    function createJob() {
      return createHistoryPurgeCronJob(
        { purgeAsync } as unknown as HistoryPurgeService,
        logger as unknown as winston.Logger,
      );
    }

    it("purges history at second 15 of every minute", async () => {
      purgeAsync.resolves();
      const job = createJob();

      await clock.tickAsync(44_999);
      assert.equal(purgeAsync.callCount, 0);
      await clock.tickAsync(1);
      assert.equal(purgeAsync.callCount, 1);
      await clock.tickAsync(60_000);
      assert.equal(purgeAsync.callCount, 2);

      await job.stop();
    });

    it("skips a run while the previous one is still going", async () => {
      purgeAsync.returns(new Promise(() => {}));
      const job = createJob();

      await clock.tickAsync(110_000);

      assert.equal(purgeAsync.callCount, 1);
      assert.isTrue(
        logger.warn.calledWith("History purge cron skipped: previous job still running.", {
          "sproot.cron.job": "history-purge",
        }),
      );
      assert.deepEqual(await telemetry.getSumValuesAsync(CRON_SKIPS_METRIC, "sproot.cron.job"), {
        "history-purge": 1,
      });

      await job.stop();
    });

    it("logs an error from a run and keeps running", async () => {
      purgeAsync.onFirstCall().rejects(new Error("DB Error"));
      purgeAsync.onSecondCall().resolves();
      const job = createJob();

      await clock.tickAsync(110_000);

      assert.equal(purgeAsync.callCount, 2);
      assert.isTrue(
        logger.error.calledWith("Exception in history purge loop: Error: DB Error", {
          "sproot.cron.job": "history-purge",
          err: sinon.match.instanceOf(Error).and(sinon.match.has("message", "DB Error")),
        }),
      );
      assert.sameDeepMembers(await telemetry.getHistogramCountsAsync(CRON_RUN_DURATION_METRIC), [
        { "sproot.cron.job": "history-purge", "sproot.outcome": "failure", count: 1 },
        { "sproot.cron.job": "history-purge", "sproot.outcome": "success", count: 1 },
      ]);

      await job.stop();
    });
  });
});
