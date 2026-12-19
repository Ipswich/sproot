import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { HistoryPurgeService } from "../HistoryPurgeService";
import type {
  HistoryPurgeBatchResult,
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
    purgedBefore: null,
  };
  const sensorEntry: HistoryPurgeEntry = {
    historyTable: "sensor_data",
    deviceId: 2,
    queuedAt: new Date(),
    purgedBefore: null,
  };

  function batch(
    entry: HistoryPurgeEntry,
    deletedRows: number,
    reachedPresent = false,
    day = 1,
  ): HistoryPurgeBatchResult {
    return {
      entry: { ...entry, purgedBefore: new Date(Date.UTC(2026, 0, day)) },
      deletedRows,
      reachedPresent,
    };
  }

  beforeEach(() => {
    repository = {
      getQueueAsync: sinon.stub(),
      deleteNextWindowAsync: sinon.stub(),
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
      pauseMilliseconds: 0,
    });
  }

  it("does nothing when the queue is empty", async () => {
    repository.getQueueAsync.resolves([]);

    await createService().purgeAsync();

    assert.isTrue(repository.deleteNextWindowAsync.notCalled);
    assert.isTrue(repository.removeIfPurgedAsync.notCalled);
  });

  it("passes each batch's updated entry to the next batch", async () => {
    repository.getQueueAsync.resolves([outputEntry]);
    const first = batch(outputEntry, 100, false, 2);
    const second = batch(first.entry, 50, false, 4);
    const third = batch(second.entry, 10, true, 6);
    repository.deleteNextWindowAsync.onCall(0).resolves(first);
    repository.deleteNextWindowAsync.onCall(1).resolves(second);
    repository.deleteNextWindowAsync.onCall(2).resolves(third);
    repository.removeIfPurgedAsync.resolves(true);

    await createService().purgeAsync();

    assert.equal(repository.deleteNextWindowAsync.callCount, 3);
    assert.isTrue(repository.deleteNextWindowAsync.getCall(0).calledWithExactly(outputEntry, 2));
    assert.isTrue(repository.deleteNextWindowAsync.getCall(1).calledWithExactly(first.entry, 2));
    assert.isTrue(repository.deleteNextWindowAsync.getCall(2).calledWithExactly(second.entry, 2));
    assert.isTrue(repository.removeIfPurgedAsync.calledOnceWithExactly(third.entry, 60));
    assert.isTrue(logger.info.calledOnce);
    assert.include(logger.debug.firstCall.args[0] as unknown as string, "160 rows");
  });

  it("keeps going through windows that have no rows", async () => {
    repository.getQueueAsync.resolves([outputEntry]);
    repository.deleteNextWindowAsync.onCall(0).resolves(batch(outputEntry, 0));
    repository.deleteNextWindowAsync.onCall(1).resolves(batch(outputEntry, 20, true));
    repository.removeIfPurgedAsync.resolves(true);

    await createService().purgeAsync();

    assert.equal(repository.deleteNextWindowAsync.callCount, 2);
    assert.isTrue(repository.removeIfPurgedAsync.calledOnce);
  });

  it("does not log completion when the entry is kept", async () => {
    repository.getQueueAsync.resolves([outputEntry]);
    repository.deleteNextWindowAsync.resolves(batch(outputEntry, 0, true));
    repository.removeIfPurgedAsync.resolves(false);

    await createService().purgeAsync();

    assert.isTrue(repository.removeIfPurgedAsync.calledOnce);
    assert.isTrue(logger.info.notCalled);
    assert.isTrue(logger.debug.notCalled);
  });

  it("stops after the batch limit without removing the entry", async () => {
    repository.getQueueAsync.resolves([outputEntry, sensorEntry]);
    repository.deleteNextWindowAsync.resolves(batch(outputEntry, 100));

    await createService(3).purgeAsync();

    assert.equal(repository.deleteNextWindowAsync.callCount, 3);
    assert.isTrue(
      repository.deleteNextWindowAsync
        .getCalls()
        .every((call) => call.args[0].historyTable === "output_data"),
    );
    assert.isTrue(repository.removeIfPurgedAsync.notCalled);
  });

  it("shares the batch limit across entries", async () => {
    repository.getQueueAsync.resolves([outputEntry, sensorEntry]);
    repository.deleteNextWindowAsync.withArgs(outputEntry).resolves(batch(outputEntry, 10, true));
    repository.deleteNextWindowAsync.resolves(batch(sensorEntry, 10));
    repository.removeIfPurgedAsync.resolves(true);

    await createService(3).purgeAsync();

    assert.equal(repository.deleteNextWindowAsync.callCount, 3);
    assert.equal(repository.deleteNextWindowAsync.getCall(1).args[0], sensorEntry);
    assert.isTrue(repository.removeIfPurgedAsync.calledOnce);
  });

  it("logs a failed entry and continues with the next", async () => {
    repository.getQueueAsync.resolves([outputEntry, sensorEntry]);
    repository.deleteNextWindowAsync.withArgs(outputEntry).rejects(new Error("DB Error"));
    repository.deleteNextWindowAsync.withArgs(sensorEntry).resolves(batch(sensorEntry, 0, true));
    repository.removeIfPurgedAsync.resolves(true);

    await createService().purgeAsync();

    assert.isTrue(logger.error.calledOnce);
    assert.isTrue(
      (logger.error as sinon.SinonStub).calledWith("Failed to purge history", {
        "sproot.database.table": "output_data",
        "sproot.history.device.id": 1,
        err: sinon.match.has("message", "DB Error"),
      }),
    );
    assert.isTrue(repository.removeIfPurgedAsync.calledOnce);
    assert.equal(repository.removeIfPurgedAsync.firstCall.args[0].historyTable, "sensor_data");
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

  it("pauses between batches but not before the first", async () => {
    const clock = sinon.useFakeTimers();
    repository.getQueueAsync.resolves([outputEntry, sensorEntry]);
    repository.deleteNextWindowAsync.withArgs(outputEntry).resolves(batch(outputEntry, 10));
    repository.deleteNextWindowAsync.resolves(batch(sensorEntry, 10));
    repository.deleteNextWindowAsync.onCall(1).resolves(batch(outputEntry, 10, true));
    repository.removeIfPurgedAsync.resolves(true);
    const service = new HistoryPurgeService(repository, logger as unknown as winston.Logger, {
      maxBatchesPerRun: 3,
      pauseMilliseconds: 1000,
    });

    const run = service.purgeAsync();
    await clock.tickAsync(0);
    assert.equal(repository.deleteNextWindowAsync.callCount, 1);
    await clock.tickAsync(999);
    assert.equal(repository.deleteNextWindowAsync.callCount, 1);
    await clock.tickAsync(1);
    assert.equal(repository.deleteNextWindowAsync.callCount, 2);
    await clock.tickAsync(1000);
    assert.equal(repository.deleteNextWindowAsync.callCount, 3);
    assert.equal(repository.deleteNextWindowAsync.thirdCall.args[0], sensorEntry);
    await run;
    clock.restore();
  });

  it("uses the default options when none are given", async () => {
    repository.getQueueAsync.resolves([outputEntry]);
    repository.deleteNextWindowAsync.resolves(batch(outputEntry, 0, true));
    repository.removeIfPurgedAsync.resolves(false);

    await new HistoryPurgeService(repository, logger as unknown as winston.Logger).purgeAsync();

    assert.isTrue(repository.deleteNextWindowAsync.calledOnceWithExactly(outputEntry, 1));
    assert.equal(repository.removeIfPurgedAsync.firstCall.args[1], 300);
  });
});
