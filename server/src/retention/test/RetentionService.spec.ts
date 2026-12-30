import { describe, it } from "mocha";
import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { ISettingsRepository } from "../../database/settings/ISettingsRepository";
import type { IRetentionRepository } from "../../database/repositories/retention/IRetentionRepository";
import { RetentionService } from "../RetentionService";

const SENSOR_TABLES = ["sensor_data", "sensor_data_5m", "sensor_data_1h", "sensor_data_1d"];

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
    service = new RetentionService(settingsRepo, retentionRepo, logger);
  });

  afterEach(() => {
    sinon.restore();
  });

  describe("isRetentionSetting", () => {
    it("is true only for the data retention settings", () => {
      assert.isTrue(service.isRetentionSetting("sensors.data_retention"));
      assert.isTrue(service.isRetentionSetting("outputs.data_retention"));
      assert.isFalse(service.isRetentionSetting("system.backup_retention"));
    });
  });

  describe("replacePoliciesAsync", () => {
    it("replaces the policies through the repository it is given", async () => {
      const transactionRepo = {
        replaceRetentionPoliciesAsync: sinon.stub().resolves(),
      } as unknown as sinon.SinonStubbedInstance<IRetentionRepository>;

      await service.replacePoliciesAsync(transactionRepo, "sensors.data_retention", " 30 days ");

      assert.isTrue(
        transactionRepo.replaceRetentionPoliciesAsync.calledOnceWithExactly(
          SENSOR_TABLES,
          "30 days",
        ),
      );
      assert.isTrue(retentionRepo.replaceRetentionPoliciesAsync.notCalled);
    });

    it("removes the policies for a null or blank duration", async () => {
      await service.replacePoliciesAsync(retentionRepo, "sensors.data_retention", null);
      await service.replacePoliciesAsync(retentionRepo, "sensors.data_retention", "  ");

      assert.deepEqual(retentionRepo.replaceRetentionPoliciesAsync.args, [
        [SENSOR_TABLES, null],
        [SENSOR_TABLES, null],
      ]);
    });

    it("does nothing for a setting with no retention targets", async () => {
      await service.replacePoliciesAsync(retentionRepo, "system.backup_retention", "30 days");

      assert.isTrue(retentionRepo.replaceRetentionPoliciesAsync.notCalled);
    });
  });

  describe("runPoliciesAsync", () => {
    it("runs the job of each table that has a policy", async () => {
      retentionRepo.getPolicyJobIdAsync.withArgs("sensor_data_1h").resolves(null);

      await service.runPoliciesAsync("sensors.data_retention");

      assert.equal(retentionRepo.runPolicyJobAsync.callCount, 3);
    });

    it("keeps running the other tables' jobs when one fails", async () => {
      retentionRepo.runPolicyJobAsync.onFirstCall().rejects(new Error("job failed"));
      const warn = sinon.stub(logger, "warn");

      await service.runPoliciesAsync("sensors.data_retention");

      assert.equal(retentionRepo.runPolicyJobAsync.callCount, 4);
      assert.isTrue(warn.calledOnce);
      assert.isTrue(
        (warn as sinon.SinonStub).calledWith("Failed to immediately execute retention policy", {
          "sproot.database.table": "sensor_data",
          err: sinon.match.has("message", "job failed"),
        }),
      );
    });
  });

  describe("reconcileAllAsync", () => {
    it("applies and runs the stored value of each setting", async () => {
      settingsRepo.getAsync.withArgs("outputs.data_retention").resolves(null);

      await service.reconcileAllAsync();

      assert.deepEqual(retentionRepo.replaceRetentionPoliciesAsync.args, [
        [SENSOR_TABLES, "30 days"],
        [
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
        ],
      ]);
      assert.equal(retentionRepo.runPolicyJobAsync.callCount, 11);
    });

    it("logs a failed setting and goes on to the next one", async () => {
      retentionRepo.replaceRetentionPoliciesAsync.onFirstCall().rejects(new Error("DB error"));
      const error = sinon.stub(logger, "error");

      await service.reconcileAllAsync();

      assert.equal(retentionRepo.replaceRetentionPoliciesAsync.callCount, 2);
      assert.isTrue(error.calledOnce);
      assert.isTrue(
        (error as sinon.SinonStub).calledWith("Failed to reconcile retention", {
          "sproot.setting.key": "sensors.data_retention",
          err: sinon.match.has("message", "DB error"),
        }),
      );
    });
  });

  describe("isApplicableDurationAsync", () => {
    it("returns PostgreSQL's answer for the duration", async () => {
      retentionRepo.isApplicableIntervalAsync.withArgs("200000000 years").resolves(false);

      assert.isTrue(await service.isApplicableDurationAsync("30 days"));
      assert.isFalse(await service.isApplicableDurationAsync("200000000 years"));
    });
  });
});
