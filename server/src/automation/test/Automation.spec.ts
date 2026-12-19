import { Automation } from "../Automation";
import { AutomationEvent } from "../AutomationEvent";
import { IAutomationEventPayload } from "@sproot/automation/IAutomationEventPayload";
import { assert } from "chai";
import sinon from "sinon";
import { SensorList } from "../../sensors/list/SensorList";
import { OutputList } from "../../outputs/list/OutputList";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { createConditionsRepositoryStub } from "../../test/stubs";

describe("Automation.ts tests", () => {
  describe("evaluate", () => {
    it("should return true when conditions are met", async () => {
      const conditions = createConditionsRepositoryStub();
      const sensorListMock = sinon.createStubInstance(SensorList);
      const outputListMock = sinon.createStubInstance(OutputList);

      // No conditions should return false
      conditions.sensor.getAsync.resolves([]);
      conditions.output.getAsync.resolves([]);
      conditions.time.getAsync.resolves([]);
      conditions.weekday.getAsync.resolves([]);
      conditions.weekday.getAsync.resolves([]);
      conditions.month.getAsync.resolves([]);
      conditions.dateRange.getAsync.resolves([]);

      const automation = await Automation.createInstanceAsync(1, "test", "or", true, conditions);
      const result1 = await automation.evaluate(sensorListMock, outputListMock, new Date());
      assert.isFalse(result1.result);

      // Add a condition (empty time range matches always)
      conditions.sensor.getAsync.resolves([]);
      conditions.output.getAsync.resolves([]);
      conditions.time.getAsync.resolves([
        {
          id: 1,
          automationId: 1,
          groupType: "allOf",
          startTime: null,
          endTime: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
        },
      ]);
      conditions.weekday.getAsync.resolves([]);
      conditions.weekday.getAsync.resolves([]);
      conditions.month.getAsync.resolves([]);
      conditions.dateRange.getAsync.resolves([]);

      // Reload conditions from DB
      await automation.conditions.loadAsync();

      const result2 = await automation.evaluate(sensorListMock, outputListMock, new Date());
      assert.isTrue(result2.result);
      assert.equal(result2.conditions.allOf.length, 1);
    });

    it("should return false when conditions are not met", async () => {
      const conditions = createConditionsRepositoryStub();
      const sensorListMock = sinon.createStubInstance(SensorList);
      const outputListMock = sinon.createStubInstance(OutputList);
      const now = new Date();
      now.setHours(12);

      // Initial load with empty conditions
      conditions.sensor.getAsync.resolves([]);
      conditions.output.getAsync.resolves([]);
      conditions.time.getAsync.resolves([]);
      conditions.weekday.getAsync.resolves([]);
      conditions.weekday.getAsync.resolves([]);
      conditions.month.getAsync.resolves([]);
      conditions.dateRange.getAsync.resolves([]);

      const automation = await Automation.createInstanceAsync(1, "test", "or", true, conditions);

      // Add conditions that don't match (time is 12:00, condition requires >= 13:00)
      conditions.sensor.getAsync.resolves([]);
      conditions.output.getAsync.resolves([]);
      conditions.time.getAsync.resolves([
        {
          id: 1,
          automationId: 1,
          groupType: "allOf",
          startTime: "13:00",
          endTime: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
        },
        {
          id: 2,
          automationId: 1,
          groupType: "allOf",
          startTime: "12:00",
          endTime: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
        },
      ]);
      conditions.weekday.getAsync.resolves([]);
      conditions.weekday.getAsync.resolves([]);
      conditions.month.getAsync.resolves([]);
      conditions.dateRange.getAsync.resolves([]);

      // Reload conditions from DB
      await automation.conditions.loadAsync();

      const result = await automation.evaluate(sensorListMock, outputListMock, now);
      assert.isFalse(result.result);
    });
  });

  describe("lookback state", () => {
    it("queries a lookback condition's history at the first evaluation's time, once per load", async () => {
      const conditions = createConditionsRepositoryStub();
      conditions.sensor.getAsync.resolves([
        {
          id: 1,
          automationId: 1,
          groupType: "allOf",
          sensorId: 1,
          sensorName: "Sensor",
          readingType: ReadingType.temperature,
          operator: "greater",
          comparisonValue: 20,
          comparisonLookback: 10,
        },
      ]);
      const sensorList = {
        sensors: { 1: { lastReading: { [ReadingType.temperature]: "25" } } },
      } as unknown as SensorList;
      const outputList = { outputs: {} } as unknown as OutputList;
      const firstEvaluation = new Date("2021-03-04T05:06:07Z");
      const secondEvaluation = new Date("2021-03-04T05:07:07Z");
      const afterReload = new Date("2021-03-04T05:08:07Z");

      const automation = await Automation.createInstanceAsync(1, "test", "and", true, conditions);
      assert.isTrue(conditions.sensor.getMostRecentViolationAsync.notCalled);

      await automation.evaluate(sensorList, outputList, firstEvaluation);
      await automation.evaluate(sensorList, outputList, secondEvaluation);
      await automation.conditions.loadAsync();
      await automation.evaluate(sensorList, outputList, afterReload);

      assert.deepEqual(
        conditions.sensor.getMostRecentViolationAsync.getCalls().map((call) => call.args[5]),
        [firstEvaluation, afterReload],
      );
    });

    it("does not trigger when the history shows a violation within the lookback window", async () => {
      const conditions = createConditionsRepositoryStub();
      conditions.sensor.getAsync.resolves([
        {
          id: 1,
          automationId: 1,
          groupType: "allOf",
          sensorId: 1,
          sensorName: "Sensor",
          readingType: ReadingType.temperature,
          operator: "greater",
          comparisonValue: 20,
          comparisonLookback: 10,
        },
      ]);
      const now = new Date("2021-03-04T05:06:07Z");
      conditions.sensor.getMostRecentViolationAsync.resolves(new Date(now.getTime() - 60_000));
      const sensorList = {
        sensors: { 1: { lastReading: { [ReadingType.temperature]: "25" } } },
      } as unknown as SensorList;
      const outputList = { outputs: {} } as unknown as OutputList;

      const automation = await Automation.createInstanceAsync(1, "test", "and", true, conditions);
      const result = await automation.evaluate(sensorList, outputList, now);

      assert.isFalse(result.result);
    });
  });

  describe("enabled flag", () => {
    it("should return false for disabled automations", async () => {
      const conditions = createConditionsRepositoryStub();
      const sensorListMock = sinon.createStubInstance(SensorList);
      const outputListMock = sinon.createStubInstance(OutputList);

      // Initial load with empty conditions
      conditions.sensor.getAsync.resolves([]);
      conditions.output.getAsync.resolves([]);
      conditions.time.getAsync.resolves([]);
      conditions.weekday.getAsync.resolves([]);
      conditions.weekday.getAsync.resolves([]);
      conditions.month.getAsync.resolves([]);
      conditions.dateRange.getAsync.resolves([]);

      const automationEnabled = await Automation.createInstanceAsync(
        1,
        "enabledAutomation",
        "or",
        true,
        conditions,
      );
      const automationDisabled = await Automation.createInstanceAsync(
        2,
        "disabledAutomation",
        "or",
        false,
        conditions,
      );

      // No conditions, both should return false
      let result = await automationEnabled.evaluate(sensorListMock, outputListMock, new Date());
      assert.isFalse(result.result);
      result = await automationDisabled.evaluate(sensorListMock, outputListMock, new Date());
      assert.isFalse(result.result);

      // Add a condition to the enabled automation
      conditions.sensor.getAsync.resolves([]);
      conditions.output.getAsync.resolves([]);
      conditions.time.getAsync.resolves([
        {
          id: 1,
          automationId: 1,
          groupType: "anyOf",
          startTime: null,
          endTime: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
        },
      ]);
      conditions.weekday.getAsync.resolves([]);
      conditions.weekday.getAsync.resolves([]);
      conditions.month.getAsync.resolves([]);
      conditions.dateRange.getAsync.resolves([]);

      // Reload conditions from DB
      await automationEnabled.conditions.loadAsync();
      await automationDisabled.conditions.loadAsync();

      result = await automationEnabled.evaluate(sensorListMock, outputListMock, new Date());
      assert.isTrue(result.result);

      result = await automationDisabled.evaluate(sensorListMock, outputListMock, new Date());
      assert.isFalse(result.result);
    });
  });

  describe("AutomationEvent", () => {
    it("should create event with triggered automations", () => {
      const payload: IAutomationEventPayload = {
        automationId: 1,
        automationName: "testAutomation",
        operator: "or",
        conditions: {
          allOf: [
            {
              condition: {
                kind: "time",
                id: 1,
                startTime: "10:00",
                endTime: "12:00",
              },
              result: true,
              observedValue: null,
              observedAt: null,
            },
          ],
          anyOf: [],
          oneOf: [],
        },
      };

      const triggeredAutomations = new Map<number, IAutomationEventPayload>();
      triggeredAutomations.set(1, payload);

      const event = new AutomationEvent(triggeredAutomations, new Date());
      assert.equal(event.triggeredAutomations.size, 1);
      assert.isTrue(event.triggeredAutomations.has(1));
    });
  });
});
