import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { createHistoryPurgeCronJob } from "../CronJobs";
import { HistoryPurgeService } from "../../history/HistoryPurgeService";

describe("CronJobs", () => {
  describe("createHistoryPurgeCronJob", () => {
    let clock: sinon.SinonFakeTimers;
    let logger: { warn: sinon.SinonStub; error: sinon.SinonStub };
    let purgeAsync: sinon.SinonStub;

    beforeEach(() => {
      clock = sinon.useFakeTimers({ now: new Date("2026-01-01T00:00:30Z") });
      logger = { warn: sinon.stub(), error: sinon.stub() };
      purgeAsync = sinon.stub();
    });

    afterEach(() => {
      clock.restore();
      sinon.restore();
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

      await job.stop();
    });
  });
});
