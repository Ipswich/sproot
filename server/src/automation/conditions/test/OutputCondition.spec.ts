import { assert } from "chai";
import sinon from "sinon";
import { OutputBase } from "../../../outputs/base/OutputBase";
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
});
