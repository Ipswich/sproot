import { describe, it } from "mocha";
import { assert } from "chai";
import sinon from "sinon";
import { SettingsService } from "../SettingsService";
import { ISettingsRepository } from "../../database/settings/ISettingsRepository";
import type { IRetentionRepository } from "../../database/repositories/retention/IRetentionRepository";
import type { ISprootTransaction } from "../../database/ISprootDB";
import { RetentionService } from "../../retention/RetentionService";
import { SETTINGS } from "../../database/settings/SettingsSchema";
import { MemoryEventBus } from "../../eventbus/MemoryEventBus";
import { Events } from "../../eventbus/events/Events";
import winston from "winston";

describe("SettingsService", () => {
  let repoStub: sinon.SinonStubbedInstance<ISettingsRepository>;
  let service: SettingsService;
  let eventBus: MemoryEventBus;

  let mockRepo: ISettingsRepository;
  let transactionSettings: sinon.SinonStubbedInstance<ISettingsRepository>;
  let transactionRetention: sinon.SinonStubbedInstance<IRetentionRepository>;
  let retentionRepo: sinon.SinonStubbedInstance<IRetentionRepository>;
  let runInTransactionAsync: sinon.SinonStub;

  beforeEach(() => {
    mockRepo = {
      getAllAsync: sinon.stub().resolves({
        [SETTINGS.sensors.data_retention]: undefined,
        [SETTINGS.outputs.data_retention]: undefined,
        [SETTINGS.system.backup_retention]: undefined,
        [SETTINGS.system.log_debug]: false,
        [SETTINGS.system.latitude]: undefined,
        [SETTINGS.system.longitude]: undefined,
      }),
      getAsync: sinon.stub().callsFake(async (_key) => undefined),
      getManyAsync: sinon.stub().resolves({}),
      setAsync: sinon.stub().resolves(),
      existsAsync: sinon.stub().resolves(true),
      deleteAsync: sinon.stub().resolves(),
      syncDefaultsAsync: sinon.stub().resolves(),
    };
    const logger = winston.createLogger({ silent: true });
    eventBus = new MemoryEventBus(logger);
    transactionSettings = {
      setAsync: sinon.stub().resolves(),
    } as unknown as sinon.SinonStubbedInstance<ISettingsRepository>;
    transactionRetention = {
      replaceRetentionPoliciesAsync: sinon.stub().resolves(),
    } as unknown as sinon.SinonStubbedInstance<IRetentionRepository>;
    retentionRepo = {
      getPolicyJobIdAsync: sinon.stub().resolves(7),
      runPolicyJobAsync: sinon.stub().resolves(),
    } as unknown as sinon.SinonStubbedInstance<IRetentionRepository>;
    runInTransactionAsync = sinon
      .stub()
      .callsFake((work: (transaction: ISprootTransaction) => Promise<unknown>) =>
        work({
          settings: transactionSettings,
          retention: transactionRetention,
        } as unknown as ISprootTransaction),
      );
    service = new SettingsService(
      { settings: mockRepo, runInTransactionAsync },
      new RetentionService(mockRepo, retentionRepo, logger),
      eventBus,
    );
    repoStub = mockRepo as unknown as sinon.SinonStubbedInstance<ISettingsRepository>;
  });

  afterEach(() => {
    sinon.restore();
  });

  describe("getAllAsync", () => {
    it("should delegate to repo.getAllAsync", async () => {
      await service.getAllAsync();
      assert.isTrue(repoStub.getAllAsync.calledOnce);
    });
  });

  describe("getAsync", () => {
    it("should delegate to repo.getAsync with the provided key", async () => {
      await service.getAsync(SETTINGS.sensors.data_retention);
      assert.isTrue(repoStub.getAsync.calledOnceWith(SETTINGS.sensors.data_retention));
    });
  });

  describe("getManyAsync", () => {
    it("should delegate to repo.getManyAsync with the provided keys", async () => {
      const keys = [SETTINGS.sensors.data_retention, SETTINGS.outputs.data_retention];
      await service.getManyAsync(keys);
      assert.isTrue(repoStub.getManyAsync.calledOnceWith(keys));
    });
  });

  describe("existsAsync", () => {
    it("should delegate to repo.existsAsync with the provided key", async () => {
      await service.existsAsync("some.key");
      assert.isTrue(repoStub.existsAsync.calledOnceWith("some.key"));
    });
  });

  describe("deleteAsync", () => {
    it("should delegate to repo.deleteAsync with the provided key", async () => {
      await service.deleteAsync("some.key");
      assert.isTrue(repoStub.deleteAsync.calledOnceWith("some.key"));
    });
  });

  describe("syncDefaultsAsync", () => {
    it("should delegate to repo.syncDefaultsAsync", async () => {
      await service.syncDefaultsAsync();
      assert.isTrue(repoStub.syncDefaultsAsync.calledOnce);
    });
  });

  describe("updateAsync", () => {
    it("saves every value inside one transaction", async () => {
      await service.updateAsync({
        [SETTINGS.system.latitude]: "12.5",
        [SETTINGS.system.longitude]: "45.5",
      });

      assert.isTrue(runInTransactionAsync.calledOnce);
      assert.deepEqual(transactionSettings.setAsync.args, [
        [SETTINGS.system.latitude, "12.5"],
        [SETTINGS.system.longitude, "45.5"],
      ]);
      assert.isTrue(repoStub.setAsync.notCalled);
    });

    it("replaces a data retention setting's policies in the same transaction, then runs them", async () => {
      await service.updateAsync({ [SETTINGS.sensors.data_retention]: " 30 days " });

      assert.isTrue(
        transactionRetention.replaceRetentionPoliciesAsync.calledOnceWithExactly(
          ["sensor_data", "sensor_data_5m", "sensor_data_1h", "sensor_data_1d"],
          "30 days",
        ),
      );
      assert.isTrue(
        transactionSettings.setAsync.calledOnceWithExactly(
          SETTINGS.sensors.data_retention,
          " 30 days ",
        ),
      );
      assert.equal(retentionRepo.runPolicyJobAsync.callCount, 4);
      assert.isTrue(
        retentionRepo.runPolicyJobAsync.calledAfter(
          transactionRetention.replaceRetentionPoliciesAsync,
        ),
      );
    });

    it("removes a data retention setting's policies when it is cleared", async () => {
      await service.updateAsync({ [SETTINGS.outputs.data_retention]: null });

      assert.isTrue(
        transactionRetention.replaceRetentionPoliciesAsync.calledOnceWithExactly(
          [
            "output_data",
            "output_data_5m",
            "output_data_1h",
            "output_data_1d",
            "output_power_5m",
            "output_power_1h",
            "output_power_1d",
          ],
          null,
        ),
      );
    });

    it("does not touch retention policies for backup retention", async () => {
      await service.updateAsync({ [SETTINGS.system.backup_retention]: "30 days" });

      assert.isTrue(transactionRetention.replaceRetentionPoliciesAsync.notCalled);
      assert.isTrue(retentionRepo.runPolicyJobAsync.notCalled);
    });

    it("neither runs policies nor publishes events when the transaction fails", async () => {
      transactionSettings.setAsync.rejects(new Error("DB error"));
      const handler = sinon.stub().resolves();
      eventBus.subscribe(Events.SYSTEM_LATITUDE_UPDATED, handler);

      let error: unknown;
      try {
        await service.updateAsync({
          [SETTINGS.sensors.data_retention]: "30 days",
          [SETTINGS.system.latitude]: "12.5",
        });
      } catch (e) {
        error = e;
      }

      assert.equal((error as Error)?.message, "DB error");
      assert.isTrue(retentionRepo.runPolicyJobAsync.notCalled);
      assert.isTrue(handler.notCalled);
    });

    it("starts an update only after the previous one finishes, even if it failed", async () => {
      let rejectFirst!: (error: Error) => void;
      runInTransactionAsync
        .onFirstCall()
        .returns(new Promise((_, reject) => (rejectFirst = reject)));

      const first = service.updateAsync({ [SETTINGS.sensors.data_retention]: "30 days" });
      const second = service.updateAsync({ [SETTINGS.sensors.data_retention]: "60 days" });
      await new Promise((resolve) => setImmediate(resolve));

      assert.equal(runInTransactionAsync.callCount, 1);

      rejectFirst(new Error("DB error"));
      await first.catch(() => undefined);
      await second;

      assert.equal(runInTransactionAsync.callCount, 2);
      assert.isTrue(
        transactionSettings.setAsync.calledOnceWithExactly(
          SETTINGS.sensors.data_retention,
          "60 days",
        ),
      );
    });

    it("publishes backup.retention.updated for system.backup_retention", async () => {
      const handler = sinon.stub().resolves();
      eventBus.subscribe(Events.BACKUP_RETENTION_UPDATED, handler);

      await service.updateAsync({ [SETTINGS.system.backup_retention]: "30 days" });

      assert.isTrue(handler.calledOnce);
      assert.strictEqual(handler.firstCall.args[0].type, Events.BACKUP_RETENTION_UPDATED);
      assert.strictEqual(handler.firstCall.args[0].payload.key, SETTINGS.system.backup_retention);
      assert.isTrue(handler.calledAfter(transactionSettings.setAsync));
    });

    it("publishes notifications.stale_after.updated for notifications.stale_after", async () => {
      const handler = sinon.stub().resolves();
      eventBus.subscribe(Events.NOTIFICATIONS_STALE_AFTER_UPDATED, handler);

      await service.updateAsync({ [SETTINGS.notifications.stale_after]: null });

      assert.isTrue(handler.calledOnce);
      assert.strictEqual(handler.firstCall.args[0].payload.key, SETTINGS.notifications.stale_after);
      assert.isNull(handler.firstCall.args[0].payload.value);
    });

    it("publishes system.log_debug.updated for system.log_debug", async () => {
      const handler = sinon.stub().resolves();
      eventBus.subscribe(Events.SYSTEM_LOG_DEBUG_UPDATED, handler);

      await service.updateAsync({ [SETTINGS.system.log_debug]: true });

      assert.isTrue(handler.calledOnce);
      assert.strictEqual(handler.firstCall.args[0].type, Events.SYSTEM_LOG_DEBUG_UPDATED);
      assert.strictEqual(handler.firstCall.args[0].payload.key, SETTINGS.system.log_debug);
      assert.strictEqual(handler.firstCall.args[0].payload.value, true);
    });
  });
});
