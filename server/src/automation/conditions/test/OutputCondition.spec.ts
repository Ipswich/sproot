import { assert } from "chai";
import sinon from "sinon";
import { OutputBase } from "../../../outputs/base/OutputBase";
import type { WattsReading } from "../../../outputs/base/PowerReadings";
import { OutputList } from "../../../outputs/list/OutputList";
import { OutputCondition } from "../OutputCondition";
import type { IOutputConditionsRepository } from "../../../database/repositories/automations/conditions/IOutputConditionsRepository";

describe("OutputCondition.ts tests", () => {
  describe("evaluateNumber", () => {
    it("should return true or false, depending on the condition and comparator", () => {
      const outputCondition = new OutputCondition(1, "allOf", 1, "equal", 50, null);
      const outputListMock = sinon.createStubInstance(OutputList);
      const outputMock = sinon.createStubInstance(OutputBase);
      sinon.stub(outputListMock, "outputs").value({ 1: outputMock });

      const valueStub = sinon.stub(outputMock, "value").value(51);
      assert.isFalse(outputCondition.evaluate(outputListMock, new Date()));
      valueStub.value(50);
      assert.isTrue(outputCondition.evaluate(outputListMock, new Date()));

      outputCondition.operator = "notEqual";
      assert.isFalse(outputCondition.evaluate(outputListMock, new Date()));
      valueStub.value(51);
      assert.isTrue(outputCondition.evaluate(outputListMock, new Date()));

      outputCondition.operator = "greaterOrEqual";
      valueStub.value(50);
      assert.isTrue(outputCondition.evaluate(outputListMock, new Date()));
      valueStub.value(51);
      assert.isTrue(outputCondition.evaluate(outputListMock, new Date()));

      outputCondition.operator = "greater";
      valueStub.value(50);
      assert.isFalse(outputCondition.evaluate(outputListMock, new Date()));
      valueStub.value(51);
      assert.isTrue(outputCondition.evaluate(outputListMock, new Date()));

      outputCondition.operator = "lessOrEqual";
      valueStub.value(50);
      assert.isTrue(outputCondition.evaluate(outputListMock, new Date()));
      valueStub.value(49);
      assert.isTrue(outputCondition.evaluate(outputListMock, new Date()));

      outputCondition.operator = "less";
      valueStub.value(50);
      assert.isFalse(outputCondition.evaluate(outputListMock, new Date()));
      valueStub.value(49);
      assert.isTrue(outputCondition.evaluate(outputListMock, new Date()));
    });

    it("tracks the most recent violation for lookback evaluation", async () => {
      const outputCondition = new OutputCondition(1, "allOf", 1, "greater", 50, 3);
      const outputListMock = sinon.createStubInstance(OutputList);
      const outputMock = sinon.createStubInstance(OutputBase);
      const now = new Date();
      sinon.stub(outputListMock, "outputs").value({ 1: outputMock });
      const repository = {
        getMostRecentViolationAsync: sinon.stub().resolves(new Date(now.getTime() - 60_000)),
      } as Partial<IOutputConditionsRepository> as IOutputConditionsRepository;

      await outputCondition.initializeLookbackStateAsync(repository, now);

      sinon.stub(outputMock, "value").value(51);
      assert.isFalse(outputCondition.evaluate(outputListMock, now));

      const expiredNow = new Date(now.getTime() + 4 * 60000);
      assert.isTrue(outputCondition.evaluate(outputListMock, expiredNow));

      (outputMock.value as number) = 49;
      assert.isFalse(outputCondition.evaluate(outputListMock, expiredNow));
    });

    it("returns false in lookback mode when there is no current value", async () => {
      const outputCondition = new OutputCondition(1, "allOf", 1, "greater", 50, 3);
      const now = new Date();
      const repository = {
        getMostRecentViolationAsync: sinon.stub().resolves(null),
      } as Partial<IOutputConditionsRepository> as IOutputConditionsRepository;
      await outputCondition.initializeLookbackStateAsync(repository, now);
      const outputMock = sinon.createStubInstance(OutputBase);
      sinon.stub(outputMock, "value").value(null);

      assert.isFalse(
        outputCondition.evaluate(
          { outputs: {}, isReplacing: () => false } as unknown as OutputList,
          now,
        ),
      );
      assert.isFalse(
        outputCondition.evaluate({ outputs: { 1: outputMock } } as unknown as OutputList, now),
      );
    });
  });

  describe("lastObservedValue", () => {
    it("is the output value the last evaluation compared, or null when there was none", () => {
      const outputCondition = new OutputCondition(1, "allOf", 1, "equal", 100, null);
      const outputListMock = sinon.createStubInstance(OutputList);
      const outputMock = sinon.createStubInstance(OutputBase);
      const outputs = sinon.stub(outputListMock, "outputs").value({ 1: outputMock });
      sinon.stub(outputMock, "value").value(40);

      outputCondition.evaluate(outputListMock, new Date());
      assert.equal(outputCondition.lastObservedValue, 40);

      outputs.value({});
      assert.isFalse(outputCondition.evaluate(outputListMock, new Date()));
      assert.isNull(outputCondition.lastObservedValue);
    });
  });

  describe("lastObservedAt", () => {
    it("is the evaluation time when there was a value to compare, or null when there was none", () => {
      const outputCondition = new OutputCondition(1, "allOf", 1, "equal", 100, null);
      const outputListMock = sinon.createStubInstance(OutputList);
      const outputMock = sinon.createStubInstance(OutputBase);
      const outputs = sinon.stub(outputListMock, "outputs").value({ 1: outputMock });
      sinon.stub(outputMock, "value").value(40);
      assert.isNull(outputCondition.lastObservedAt);

      const now = new Date("2026-12-19T10:00:00Z");
      outputCondition.evaluate(outputListMock, now);
      assert.equal(outputCondition.lastObservedAt, now);

      outputs.value({});
      outputCondition.evaluate(outputListMock, new Date());
      assert.isNull(outputCondition.lastObservedAt);
    });
  });

  describe("on power", () => {
    const START = new Date("2026-12-30T10:00:00Z");
    const after = (seconds: number) => new Date(START.getTime() + seconds * 1000);

    function createCondition(lookbackMinutes: number | null = null) {
      const condition = new OutputCondition(1, "allOf", 1, "less", 5, lookbackMinutes, "watts");
      const state: {
        latestWatts: WattsReading | null;
        isPresent: boolean;
        isReplacing: boolean;
      } = { latestWatts: null, isPresent: true, isReplacing: false };
      const outputList = {
        get outputs() {
          return state.isPresent ? { 1: { value: 100, latestWatts: state.latestWatts } } : {};
        },
        isReplacing: () => state.isReplacing,
      } as unknown as OutputList;
      return {
        condition,
        state,
        read: (watts: number, seconds: number, isSettled = true) => {
          state.latestWatts = { watts, readAt: after(seconds), isSettled };
        },
        evaluateAt: (seconds: number) => condition.evaluate(outputList, after(seconds)),
      };
    }

    it("compares the watts, and observes the time of the reading", () => {
      const { condition, read, evaluateAt } = createCondition();
      read(4.9, 0);
      assert.isTrue(evaluateAt(9));
      assert.equal(condition.lastObservedValue, 4.9);
      assert.deepEqual(condition.lastObservedAt, after(0));

      read(5, 10);
      assert.isFalse(evaluateAt(10));
    });

    it("keeps using a reading for 5 minutes, then has none and restarts the hold time", () => {
      const { condition, read, evaluateAt } = createCondition(2);
      read(0, 0);
      assert.isTrue(evaluateAt(300));

      assert.isFalse(evaluateAt(301));
      assert.isNull(condition.lastObservedValue);
      assert.isNull(condition.lastObservedAt);

      read(0, 310);
      assert.isFalse(evaluateAt(310));
      assert.isTrue(evaluateAt(421));
    });

    it("waits for a reading after a switch, and restarts the hold time", () => {
      const { condition, read, evaluateAt } = createCondition(2);
      read(0, 0);
      assert.isTrue(evaluateAt(0));

      read(0, 0, false);
      assert.isFalse(evaluateAt(5));
      assert.equal(condition.lastObservedValue, 0);
      assert.deepEqual(condition.lastObservedAt, after(0));

      read(0, 10);
      assert.isFalse(evaluateAt(10));
      assert.isFalse(evaluateAt(124));
      assert.isTrue(evaluateAt(125));
    });

    it("waits for the first reading of a replaced output, and restarts the hold time", () => {
      const { condition, state, read, evaluateAt } = createCondition(2);
      read(0, 0);
      assert.isTrue(evaluateAt(0));

      state.isPresent = false;
      state.isReplacing = true;
      assert.isFalse(evaluateAt(5));
      assert.equal(condition.lastObservedValue, 0);

      state.isPresent = true;
      state.isReplacing = false;
      state.latestWatts = null;
      assert.isFalse(evaluateAt(10));
      assert.equal(condition.lastObservedValue, 0);

      read(0, 20);
      assert.isFalse(evaluateAt(20));
      assert.isTrue(evaluateAt(130));
    });

    it("has no reading once the output is gone", () => {
      const { condition, state, read, evaluateAt } = createCondition();
      read(0, 0);
      evaluateAt(0);

      state.isPresent = false;

      assert.isFalse(evaluateAt(1));
      assert.isNull(condition.lastObservedValue);
    });

    describe("replacing a condition", () => {
      const initializeAsync = async (condition: OutputCondition) => {
        const getMostRecentViolationAsync = sinon.stub().resolves(null);
        await condition.initializeLookbackStateAsync(
          {
            getMostRecentViolationAsync,
          } as Partial<IOutputConditionsRepository> as IOutputConditionsRepository,
          START,
        );
        return getMostRecentViolationAsync;
      };

      it("continues its hold time", async () => {
        const previous = createCondition(2);
        previous.read(0, 0, false);
        previous.evaluateAt(0);

        const { condition, read, evaluateAt } = createCondition(2);
        condition.continueFrom(previous.condition);
        sinon.assert.notCalled(await initializeAsync(condition));

        read(0, 10);
        assert.isFalse(evaluateAt(119));
        assert.isTrue(evaluateAt(120));
      });

      it("starts from the history when it compares something else", async () => {
        const previous = createCondition(3);
        previous.read(0, 0, false);
        previous.evaluateAt(0);

        const { condition } = createCondition(2);
        condition.continueFrom(previous.condition);

        sinon.assert.calledOnce(await initializeAsync(condition));
      });
    });

    describe("after a restart", () => {
      const restoreAsync = async (condition: OutputCondition) => {
        const getMostRecentViolationAsync = sinon.stub().resolves(null);
        await condition.initializeLookbackStateAsync(
          {
            getMostRecentViolationAsync,
          } as Partial<IOutputConditionsRepository> as IOutputConditionsRepository,
          START,
        );
        return getMostRecentViolationAsync;
      };

      it("continues the hold time from the history when a reading comes within 5 minutes", async () => {
        const { condition, read, evaluateAt } = createCondition(2);
        const getViolationAsync = await restoreAsync(condition);
        sinon.assert.calledOnceWithExactly(getViolationAsync, 1, "watts", "less", 5, 2, START);
        assert.isFalse(evaluateAt(0));

        read(0, 10);
        assert.isTrue(evaluateAt(10));
      });

      it("restarts the hold time when no reading comes within 5 minutes", async () => {
        const { condition, read, evaluateAt } = createCondition(2);
        await restoreAsync(condition);
        evaluateAt(0);
        assert.isFalse(evaluateAt(301));

        read(0, 310);
        assert.isFalse(evaluateAt(310));
      });
    });
  });
});
