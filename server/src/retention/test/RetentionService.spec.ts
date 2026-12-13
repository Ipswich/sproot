import { describe, it } from "mocha";
import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { MemoryEventBus } from "../../eventbus/MemoryEventBus";
import { ISettingsRepository } from "../../database/settings/ISettingsRepository";
import type { IRetentionRepository } from "../../database/repositories/retention/IRetentionRepository";
import { RetentionService } from "../RetentionService";

describe("RetentionService", () => {
  let logger: winston.Logger;
  let settingsRepo: sinon.SinonStubbedInstance<ISettingsRepository>;
  let retentionRepo: sinon.SinonStubbedInstance<IRetentionRepository>;
  let service: RetentionService;

  beforeEach(() => {
    logger = winston.createLogger({ silent: true });
    settingsRepo = {
      getAsync: sinon.stub().resolves("30 days"),
    } as unknown as sinon.SinonStubbedInstance<ISettingsRepository>;
    retentionRepo = {
      replaceRetentionPoliciesAsync: sinon.stub().resolves(),
      getPolicyJobIdAsync: sinon.stub().resolves(1),
      runPolicyJobAsync: sinon.stub().resolves(),
      isApplicableIntervalAsync: sinon.stub().resolves(true),
    } as unknown as sinon.SinonStubbedInstance<IRetentionRepository>;
    service = new RetentionService(settingsRepo, retentionRepo, new MemoryEventBus(logger), logger);
  });

  afterEach(() => {
    sinon.restore();
    service[Symbol.dispose]();
  });

  describe("reconcileAsync", () => {
    it("does nothing for a setting with no retention targets", async () => {
      await service.reconcileAsync("system.backup_retention");

      assert.isTrue(settingsRepo.getAsync.notCalled);
      assert.isTrue(retentionRepo.replaceRetentionPoliciesAsync.notCalled);
    });

    it("leaves the policies alone and warns when the stored duration is invalid", async () => {
      settingsRepo.getAsync.resolves("forever");
      const warn = sinon.stub(logger, "warn");

      await service.reconcileAsync("sensors.data_retention");

      assert.isTrue(retentionRepo.replaceRetentionPoliciesAsync.notCalled);
      assert.isTrue(warn.calledOnce);
    });

    it("keeps running the other tables' jobs when one fails", async () => {
      retentionRepo.runPolicyJobAsync.onFirstCall().rejects(new Error("job failed"));
      const warn = sinon.stub(logger, "warn");

      await service.reconcileAsync("sensors.data_retention");

      assert.equal(retentionRepo.runPolicyJobAsync.callCount, 4);
      assert.isTrue(warn.calledOnce);
    });

    it("rejects when the policies cannot be replaced", async () => {
      retentionRepo.replaceRetentionPoliciesAsync.rejects(new Error("DB error"));

      let error: unknown;
      try {
        await service.reconcileAsync("sensors.data_retention");
      } catch (e) {
        error = e;
      }

      assert.equal((error as Error)?.message, "DB error");
      assert.isTrue(retentionRepo.runPolicyJobAsync.notCalled);
    });

    it("starts a reconcile of a setting only after the previous one finishes, even if it failed", async () => {
      let rejectFirst!: (error: Error) => void;
      retentionRepo.replaceRetentionPoliciesAsync
        .onFirstCall()
        .returns(new Promise((_, reject) => (rejectFirst = reject)));

      const first = service.reconcileAsync("sensors.data_retention");
      const second = service.reconcileAsync("sensors.data_retention");
      await new Promise((resolve) => setImmediate(resolve));

      assert.equal(retentionRepo.replaceRetentionPoliciesAsync.callCount, 1);

      rejectFirst(new Error("DB error"));
      await first.catch(() => undefined);
      await second;

      assert.equal(retentionRepo.replaceRetentionPoliciesAsync.callCount, 2);
    });
  });

  describe("reconcileAllAsync", () => {
    it("logs a failed setting and goes on to the next one", async () => {
      retentionRepo.replaceRetentionPoliciesAsync.onFirstCall().rejects(new Error("DB error"));
      const error = sinon.stub(logger, "error");

      await service.reconcileAllAsync();

      assert.equal(retentionRepo.replaceRetentionPoliciesAsync.callCount, 2);
      assert.isTrue(error.calledOnce);
    });
  });

  describe("isApplicableDurationAsync", () => {
    it("rejects a malformed duration without querying the database", async () => {
      assert.isFalse(await service.isApplicableDurationAsync("0 days"));
      assert.isTrue(retentionRepo.isApplicableIntervalAsync.notCalled);
    });

    it("rejects a well-formed duration the database cannot apply", async () => {
      retentionRepo.isApplicableIntervalAsync.resolves(false);

      assert.isFalse(await service.isApplicableDurationAsync("200000000 years"));
    });
  });
});
