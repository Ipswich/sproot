import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { HistoryPurgeService } from "../HistoryPurgeService";
import type {
  HistoryPurgeEntry,
  IHistoryPurgeRepository,
} from "../../database/repositories/history-purge/IHistoryPurgeRepository";

describe("HistoryPurgeService", () => {
  let repository: sinon.SinonStubbedInstance<IHistoryPurgeRepository>;
  let logger: sinon.SinonStubbedInstance<winston.Logger>;

  const outputEntry: HistoryPurgeEntry = {
    historyTable: "output_data",
    deviceId: 1,
    queuedAt: new Date(),
  };
  const sensorEntry: HistoryPurgeEntry = {
    historyTable: "sensor_data",
    deviceId: 2,
    queuedAt: new Date(),
  };

  beforeEach(() => {
    repository = {
      getQueueAsync: sinon.stub(),
      deleteOldestHistoryAsync: sinon.stub(),
      removeIfPurgedAsync: sinon.stub(),
    };
    logger = {
      info: sinon.stub(),
      debug: sinon.stub(),
      error: sinon.stub(),
    } as unknown as sinon.SinonStubbedInstance<winston.Logger>;
  });

  afterEach(() => {
    sinon.restore();
  });

  function createService(maxBatchesPerRun = 10) {
    return new HistoryPurgeService(repository, logger as unknown as winston.Logger, {
      windowDays: 2,
      maxBatchesPerRun,
      graceSeconds: 60,
    });
  }

  it("does nothing when the queue is empty", async () => {
    repository.getQueueAsync.resolves([]);

    await createService().purgeAsync();

    assert.isTrue(repository.deleteOldestHistoryAsync.notCalled);
    assert.isTrue(repository.removeIfPurgedAsync.notCalled);
  });

  it("deletes batches until none are left, then removes the entry", async () => {
    repository.getQueueAsync.resolves([outputEntry]);
    repository.deleteOldestHistoryAsync.onCall(0).resolves(100);
    repository.deleteOldestHistoryAsync.onCall(1).resolves(50);
    repository.deleteOldestHistoryAsync.onCall(2).resolves(0);
    repository.removeIfPurgedAsync.resolves(true);

    await createService().purgeAsync();

    assert.equal(repository.deleteOldestHistoryAsync.callCount, 3);
    assert.isTrue(repository.deleteOldestHistoryAsync.alwaysCalledWithExactly(outputEntry, 2));
    assert.isTrue(repository.removeIfPurgedAsync.calledOnceWithExactly(outputEntry, 60));
    assert.isTrue(logger.info.calledOnce);
  });

  it("does not log completion when the entry is kept", async () => {
    repository.getQueueAsync.resolves([outputEntry]);
    repository.deleteOldestHistoryAsync.resolves(0);
    repository.removeIfPurgedAsync.resolves(false);

    await createService().purgeAsync();

    assert.isTrue(repository.removeIfPurgedAsync.calledOnce);
    assert.isTrue(logger.info.notCalled);
  });

  it("stops after the batch limit without removing the entry", async () => {
    repository.getQueueAsync.resolves([outputEntry, sensorEntry]);
    repository.deleteOldestHistoryAsync.resolves(100);

    await createService(3).purgeAsync();

    assert.equal(repository.deleteOldestHistoryAsync.callCount, 3);
    assert.isTrue(repository.deleteOldestHistoryAsync.alwaysCalledWith(outputEntry, 2));
    assert.isTrue(repository.removeIfPurgedAsync.notCalled);
  });

  it("shares the batch limit across entries", async () => {
    repository.getQueueAsync.resolves([outputEntry, sensorEntry]);
    repository.deleteOldestHistoryAsync.withArgs(outputEntry).onCall(0).resolves(10);
    repository.deleteOldestHistoryAsync.withArgs(outputEntry).onCall(1).resolves(0);
    repository.deleteOldestHistoryAsync.withArgs(sensorEntry).resolves(10);
    repository.removeIfPurgedAsync.resolves(true);

    await createService(4).purgeAsync();

    assert.equal(repository.deleteOldestHistoryAsync.withArgs(outputEntry).callCount, 2);
    assert.equal(repository.deleteOldestHistoryAsync.withArgs(sensorEntry).callCount, 2);
    assert.isTrue(repository.removeIfPurgedAsync.calledOnceWithExactly(outputEntry, 60));
  });

  it("logs a failed entry and continues with the next", async () => {
    repository.getQueueAsync.resolves([outputEntry, sensorEntry]);
    repository.deleteOldestHistoryAsync.withArgs(outputEntry).rejects(new Error("DB Error"));
    repository.deleteOldestHistoryAsync.withArgs(sensorEntry).resolves(0);
    repository.removeIfPurgedAsync.resolves(true);

    await createService().purgeAsync();

    assert.isTrue(logger.error.calledOnce);
    assert.include(logger.error.firstCall.args[0] as unknown as string, "DB Error");
    assert.isTrue(repository.removeIfPurgedAsync.calledOnceWithExactly(sensorEntry, 60));
  });

  it("propagates a failure to read the queue", async () => {
    repository.getQueueAsync.rejects(new Error("Queue Error"));

    try {
      await createService().purgeAsync();
      assert.fail("Expected an error");
    } catch (err) {
      assert.equal((err as Error).message, "Queue Error");
    }
  });

  it("uses the default options when none are given", async () => {
    repository.getQueueAsync.resolves([outputEntry]);
    repository.deleteOldestHistoryAsync.resolves(0);
    repository.removeIfPurgedAsync.resolves(false);

    await new HistoryPurgeService(repository, logger as unknown as winston.Logger).purgeAsync();

    assert.isTrue(repository.deleteOldestHistoryAsync.calledOnceWithExactly(outputEntry, 1));
    assert.isTrue(repository.removeIfPurgedAsync.calledOnceWithExactly(outputEntry, 300));
  });
});
