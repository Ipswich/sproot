import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import {
  createAutomationsCronJob,
  createBackupCronJob,
  createDatabaseUpdateCronJob,
  createPowerReadingsCronJob,
  createCameraMaintenanceCronJob,
  createHistoryPurgeCronJob,
  createNotificationDeliveryCronJob,
  createNotificationHeartbeatCronJob,
  createNotificationHistoryPurgeCronJob,
} from "../CronJobs";
import type { INotificationEpisodesRepository } from "../../database/repositories/notifications/INotificationEpisodesRepository";
import type { INotificationDeliveriesRepository } from "../../database/repositories/notifications/INotificationDeliveriesRepository";
import { HeartbeatSender } from "../../notifications/Heartbeat";
import { NotificationDeliveryWorker } from "../../notifications/NotificationDeliveryWorker";
import { Backups } from "../Backups";
import { CameraManager } from "../../camera/CameraManager";
import { HistoryPurgeService } from "../../history/HistoryPurgeService";
import { SensorList } from "../../sensors/list/SensorList";
import { OutputList } from "../../outputs/list/OutputList";
import { AutomationService } from "../../automation/AutomationService";
import { ISystemRepository } from "../../database/repositories/system/ISystemRepository";
import { ISettingsRepository } from "../../database/settings/ISettingsRepository";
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
        logger.error.calledWith("Exception in history purge loop", {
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

    it("records each run as the root span of its own trace, with its error log inside it", async () => {
      purgeAsync.onFirstCall().resolves();
      purgeAsync.onSecondCall().rejects(new Error("DB Error"));
      let errorLogTraceId: string | undefined;
      logger.error.callsFake(() => {
        errorLogTraceId = trace.getActiveSpan()?.spanContext().traceId;
      });
      const job = createJob();

      await clock.tickAsync(110_000);

      const spans = await telemetry.getFinishedSpansAsync("cron history-purge");
      assert.lengthOf(spans, 2);
      for (const span of spans) {
        assert.isUndefined(span.parentSpanContext);
        assert.equal(span.attributes["sproot.cron.job"], "history-purge");
      }
      assert.equal(spans[0]!.status.code, SpanStatusCode.UNSET);
      assert.equal(spans[1]!.status.code, SpanStatusCode.ERROR);
      assert.equal(spans[1]!.status.message, "DB Error");
      assert.equal(errorLogTraceId, spans[1]!.spanContext().traceId);

      await job.stop();
    });

    it("records no span for a skipped run", async () => {
      purgeAsync.returns(new Promise(() => {}));
      const job = createJob();

      await clock.tickAsync(110_000);
      await job.stop();

      assert.isEmpty(await telemetry.getFinishedSpansAsync("cron history-purge"));
    });
  });

  describe("createDatabaseUpdateCronJob", () => {
    let clock: sinon.SinonFakeTimers;
    let logger: { warn: sinon.SinonStub; error: sinon.SinonStub };
    let sensorUpdateAsync: sinon.SinonStub;
    let outputUpdateAsync: sinon.SinonStub;
    let telemetry: InMemoryTelemetry;

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
      clock = sinon.useFakeTimers({ now: new Date("2026-01-01T00:00:30Z") });
      logger = { warn: sinon.stub(), error: sinon.stub() };
      sensorUpdateAsync = sinon.stub().resolves();
      outputUpdateAsync = sinon.stub().resolves();
    });

    afterEach(async () => {
      clock.restore();
      sinon.restore();
      await telemetry.unregisterAsync();
    });

    function createJob() {
      return createDatabaseUpdateCronJob(
        { updateDataStoresAsync: sensorUpdateAsync } as unknown as SensorList,
        { updateDataStoresAsync: outputUpdateAsync } as unknown as OutputList,
        logger as unknown as winston.Logger,
      );
    }

    it("writes sensor and output data every minute, each run in its own trace", async () => {
      const job = createJob();

      await clock.tickAsync(91_000);
      await job.stop();

      assert.equal(sensorUpdateAsync.callCount, 2);
      assert.equal(outputUpdateAsync.callCount, 2);
      const spans = await telemetry.getFinishedSpansAsync("cron database-update");
      assert.lengthOf(spans, 2);
      assert.notEqual(spans[0]!.spanContext().traceId, spans[1]!.spanContext().traceId);
      assert.equal(spans[0]!.attributes["sproot.cron.job"], "database-update");
      assert.sameDeepMembers(await telemetry.getHistogramCountsAsync(CRON_RUN_DURATION_METRIC), [
        { "sproot.cron.job": "database-update", "sproot.outcome": "success", count: 2 },
      ]);
    });

    it("marks a failed run's span as failed and logs the error", async () => {
      sensorUpdateAsync.rejects(new Error("DB Error"));
      const job = createJob();

      await clock.tickAsync(31_000);
      await job.stop();

      assert.isTrue(outputUpdateAsync.calledOnce);
      const [span] = await telemetry.getFinishedSpansAsync("cron database-update");
      assert.equal(span!.status.code, SpanStatusCode.ERROR);
      assert.isTrue(
        logger.error.calledWith("Exception in database update loop", {
          "sproot.cron.job": "database-update",
          err: sinon.match.instanceOf(Error),
        }),
      );
      assert.sameDeepMembers(await telemetry.getHistogramCountsAsync(CRON_RUN_DURATION_METRIC), [
        { "sproot.cron.job": "database-update", "sproot.outcome": "failure", count: 1 },
      ]);
    });
  });

  describe("createPowerReadingsCronJob", () => {
    it("reads power every 10 seconds, and keeps going after a failure", async () => {
      const clock = sinon.useFakeTimers({ now: new Date("2026-01-01T00:00:30Z") });
      const logger = { warn: sinon.stub(), error: sinon.stub() };
      const updatePowerAsync = sinon.stub().resolves();
      updatePowerAsync.onFirstCall().rejects(new Error("Read failed"));
      const job = createPowerReadingsCronJob(
        { updatePowerAsync } as unknown as OutputList,
        logger as unknown as winston.Logger,
      );

      await clock.tickAsync(30_000);
      await job.stop();

      assert.equal(updatePowerAsync.callCount, 3);
      assert.isTrue(logger.error.calledOnceWith("Exception in power readings loop"));
    });
  });

  describe("createBackupCronJob", () => {
    let clock: sinon.SinonFakeTimers;
    let logger: { info: sinon.SinonStub; warn: sinon.SinonStub; error: sinon.SinonStub };
    let createAsync: sinon.SinonStub;
    let retentionAsync: sinon.SinonStub;
    let telemetry: InMemoryTelemetry;

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
      clock = sinon.useFakeTimers({ now: new Date(2026, 0, 1, 23, 59, 30) });
      logger = {
        info: sinon.stub(),
        warn: sinon.stub(),
        error: sinon.stub(),
      };
      createAsync = sinon.stub(Backups, "createAsync").resolves();
      retentionAsync = sinon.stub(Backups, "runRetentionPolicyAsync").resolves();
    });

    afterEach(async () => {
      clock.restore();
      sinon.restore();
      await telemetry.unregisterAsync();
    });

    function createJob() {
      const timedLogger = { ...logger, startTimer: () => ({ done: sinon.stub() }) };
      return createBackupCronJob(
        {} as ISystemRepository,
        { getAsync: sinon.stub().resolves(7) } as unknown as ISettingsRepository,
        timedLogger as unknown as winston.Logger,
      );
    }

    it("backs up at midnight as the root span of its own trace", async () => {
      const job = createJob();

      await clock.tickAsync(31_000);
      await job.stop();

      assert.equal(createAsync.callCount, 1);
      assert.equal(retentionAsync.callCount, 1);
      const [span] = await telemetry.getFinishedSpansAsync("cron backup");
      assert.isUndefined(span!.parentSpanContext);
      assert.equal(span!.attributes["sproot.cron.job"], "backup");
      assert.equal(span!.status.code, SpanStatusCode.UNSET);
    });

    it("marks a failed backup's span as failed and logs the error", async () => {
      createAsync.rejects(new Error("disk full"));
      const job = createJob();

      await clock.tickAsync(31_000);
      await job.stop();

      assert.isTrue(retentionAsync.notCalled);
      const [span] = await telemetry.getFinishedSpansAsync("cron backup");
      assert.equal(span!.status.code, SpanStatusCode.ERROR);
      assert.equal(span!.status.message, "disk full");
      assert.isTrue(
        logger.error.calledWith("Exception in backup loop", {
          "sproot.cron.job": "backup",
          err: sinon.match.instanceOf(Error),
        }),
      );
    });
  });

  describe("notification cron jobs", () => {
    let clock: sinon.SinonFakeTimers;
    let logger: { warn: sinon.SinonStub; error: sinon.SinonStub };
    let telemetry: InMemoryTelemetry;

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
      clock = sinon.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
      logger = { warn: sinon.stub(), error: sinon.stub() };
    });

    afterEach(async () => {
      clock.restore();
      sinon.restore();
      await telemetry.unregisterAsync();
    });

    it("pings the heartbeat at second 30, each run as the root span of its own trace", async () => {
      const runAsync = sinon.stub();
      runAsync.onFirstCall().resolves("sent");
      runAsync.onSecondCall().rejects(new Error("settings unavailable"));
      const job = createNotificationHeartbeatCronJob(
        { runAsync } as unknown as HeartbeatSender,
        logger as unknown as winston.Logger,
      );

      await clock.tickAsync(29_999);
      assert.equal(runAsync.callCount, 0);
      await clock.tickAsync(60_001);
      await job.stop();

      assert.equal(runAsync.callCount, 2);
      const finishedSpans = telemetry.getFinishedSpansAsync("cron notification-heartbeat");
      await clock.tickAsync(1_000);
      const spans = await finishedSpans;
      assert.lengthOf(spans, 2);
      assert.isUndefined(spans[0]!.parentSpanContext);
      assert.equal(spans[0]!.status.code, SpanStatusCode.UNSET);
      assert.equal(spans[1]!.status.code, SpanStatusCode.ERROR);
      assert.equal(spans[1]!.status.message, "settings unavailable");
      assert.isTrue(
        logger.error.calledWith("Exception in notification heartbeat loop", {
          "sproot.cron.job": "notification-heartbeat",
          err: sinon.match.instanceOf(Error),
        }),
      );
    });

    it("runs the delivery worker every 5 seconds and skips a run while one is going", async () => {
      let finish: () => void = () => {};
      const runAsync = sinon
        .stub()
        .callsFake(() => new Promise<void>((resolve) => (finish = resolve)));
      const job = createNotificationDeliveryCronJob(
        { runAsync } as unknown as NotificationDeliveryWorker,
        logger as unknown as winston.Logger,
      );

      await clock.tickAsync(2_000);
      assert.equal(runAsync.callCount, 1);
      await clock.tickAsync(5_000);
      assert.equal(runAsync.callCount, 1);
      assert.isTrue(logger.warn.notCalled);
      finish();
      await clock.tickAsync(5_000);
      assert.equal(runAsync.callCount, 2);
      finish();
      await job.stop();
    });

    it("purges notification history once an hour at minute 7, second 45", async () => {
      const episodes = { purgeClosedAsync: sinon.stub().resolves(0) };
      const deliveries = { purgeAsync: sinon.stub().resolves(0) };
      const settings = { getAsync: sinon.stub().resolves("90 days") };
      const job = createNotificationHistoryPurgeCronJob(
        episodes as unknown as INotificationEpisodesRepository,
        deliveries as unknown as INotificationDeliveriesRepository,
        settings as unknown as ISettingsRepository,
        logger as unknown as winston.Logger,
      );

      await clock.tickAsync(7 * 60_000 + 44_999);
      assert.isTrue(episodes.purgeClosedAsync.notCalled);
      await clock.tickAsync(1);
      await job.stop();

      assert.isTrue(episodes.purgeClosedAsync.calledOnceWith("90 days"));
      assert.isTrue(deliveries.purgeAsync.calledOnce);
    });
  });

  describe("createCameraMaintenanceCronJob", () => {
    it("runs every hour, and records and logs a failure", async () => {
      const telemetry = new InMemoryTelemetry();
      telemetry.register();
      const clock = sinon.useFakeTimers({ now: new Date("2026-01-01T00:59:00Z") });
      const logger = { warn: sinon.stub(), error: sinon.stub() };
      const runScheduledMaintenanceAsync = sinon.stub().rejects(new Error("disk error"));
      try {
        const job = createCameraMaintenanceCronJob(
          { runScheduledMaintenanceAsync } as unknown as CameraManager,
          logger as unknown as winston.Logger,
        );

        await clock.tickAsync(59_999);
        assert.isTrue(runScheduledMaintenanceAsync.notCalled);
        await clock.tickAsync(1);
        await job.stop();

        assert.isTrue(runScheduledMaintenanceAsync.calledOnce);
        assert.isTrue(logger.error.calledOnceWith("Exception in camera maintenance loop"));
      } finally {
        clock.restore();
        sinon.restore();
        await telemetry.unregisterAsync();
      }
    });
  });

  describe("createAutomationsCronJob", () => {
    it("records no span for its runs, which happen every second", async () => {
      const telemetry = new InMemoryTelemetry();
      telemetry.register();
      const clock = sinon.useFakeTimers({ now: new Date("2026-01-01T00:00:00.500Z") });
      const evaluateAllAutomationsAsync = sinon.stub().resolves();
      const logger = {
        warn: sinon.stub(),
        error: sinon.stub(),
        startTimer: () => ({ done: sinon.stub() }),
      };
      try {
        const job = createAutomationsCronJob(
          { evaluateAllAutomationsAsync } as unknown as AutomationService,
          logger as unknown as winston.Logger,
        );
        await clock.tickAsync(3_000);
        await job.stop();

        assert.isAtLeast(evaluateAllAutomationsAsync.callCount, 3);
        assert.isEmpty(await telemetry.getAllFinishedSpansAsync());
        assert.sameDeepMembers(await telemetry.getHistogramCountsAsync(CRON_RUN_DURATION_METRIC), [
          {
            "sproot.cron.job": "automations",
            "sproot.outcome": "success",
            count: evaluateAllAutomationsAsync.callCount,
          },
        ]);
      } finally {
        clock.restore();
        sinon.restore();
        await telemetry.unregisterAsync();
      }
    });
  });
});
