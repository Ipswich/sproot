import { SDBTimeCondition } from "@sproot/common/database/SDBTimeCondition";
import { SDBOutputCondition } from "@sproot/common/database/SDBOutputCondition";
import { SDBSensorCondition } from "@sproot/common/database/SDBSensorCondition";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { OutputList } from "../../../outputs/list/OutputList";
import { OutputBase } from "../../../outputs/base/OutputBase";
import { SensorList } from "../../../sensors/list/SensorList";
import { SensorBase } from "../../../sensors/base/SensorBase";

import { Conditions } from "../Conditions";

import { assert } from "chai";
import sinon from "sinon";
import { SDBWeekdayCondition } from "@sproot/database/SDBWeekdayCondition";
import { SDBDateRangeCondition } from "@sproot/database/SDBDateRangeCondition";
import { SDBMonthCondition } from "@sproot/database/SDBMonthCondition";

const stub = () => sinon.stub().resolves();
const createStubConditionsRepository = () => {
  return {
    sensor: {
      getAsync: sinon.stub().resolves([]),
      addAsync: stub(),
      updateAsync: stub(),
      getMostRecentViolationAsync: sinon.stub().resolves(null),
      deleteAsync: stub(),
    },
    output: {
      getAsync: sinon.stub().resolves([]),
      addAsync: stub(),
      updateAsync: stub(),
      getMostRecentViolationAsync: sinon.stub().resolves(null),
      deleteAsync: stub(),
    },
    time: {
      getAsync: sinon.stub().resolves([]),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    weekday: {
      getAsync: sinon.stub().resolves([]),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    month: {
      getAsync: sinon.stub().resolves([]),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    dateRange: {
      getAsync: sinon.stub().resolves([]),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
  };
};

describe("Conditions.ts tests", () => {
  describe("evaluate", () => {
    it("should return true or false, depending on the condition and comparator", async () => {
      const conditionsRepo = createStubConditionsRepository();
      const conditions = new Conditions(1, conditionsRepo);
      // Sensor stubs
      const sensor = sinon.createStubInstance(SensorBase);
      sensor.lastReading = {
        temperature: "50",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      const sensorList = sinon.createStubInstance(SensorList);
      sinon.stub(sensorList, "sensors").value({ 1: sensor });
      // Output stubs
      const output = sinon.createStubInstance(OutputBase);
      sinon.stub(output, "value").value(50);
      const outputList = sinon.createStubInstance(OutputList);
      sinon.stub(outputList, "outputs").value({ 1: output });
      // Time stubs
      const now = new Date();
      now.setHours(12, 0);

      // No conditions should return false
      assert.isFalse(conditions.evaluate("and", sensorList, outputList, now).result);
      assert.isFalse(conditions.evaluate("or", sensorList, outputList, now).result);

      const sensorConditions = [] as SDBSensorCondition[];
      const outputConditions = [] as SDBOutputCondition[];
      const timeConditions = [] as SDBTimeCondition[];
      const weekdayConditions = [] as SDBWeekdayCondition[];
      const monthConditions = [] as SDBMonthCondition[];
      const dateRangeConditions = [] as SDBDateRangeCondition[];

      conditionsRepo.sensor.getAsync.resolves(sensorConditions);
      conditionsRepo.output.getAsync.resolves(outputConditions);
      conditionsRepo.time.getAsync.resolves(timeConditions);
      conditionsRepo.weekday.getAsync.resolves(weekdayConditions);
      conditionsRepo.weekday.getAsync.resolves(weekdayConditions);
      conditionsRepo.month.getAsync.resolves(monthConditions);
      conditionsRepo.dateRange.getAsync.resolves(dateRangeConditions);

      // Add some sensor Conditions
      sensorConditions.push({
        automationId: 1,
        id: 1,
        groupType: "allOf",
        operator: "equal",
        comparisonValue: 50,
        sensorId: 1,
        readingType: ReadingType.temperature,
      } as SDBSensorCondition);
      await conditions.loadAsync();
      assert.isTrue(conditions.evaluate("and", sensorList, outputList, now).result);
      assert.containsAllDeepKeys(
        conditions.evaluate("and", sensorList, outputList, now).conditions,
        {
          allOf: [
            {
              condition: {
                id: 1,
                kind: "sensor",
                readingType: ReadingType.temperature,
                sensorId: 1,
                comparisonValue: 50,
                operator: "equal",
                comparisonLookback: null,
              },
              result: true,
            },
          ],
        },
      );
      sensorConditions.push({
        automationId: 1,
        id: 2,
        groupType: "allOf",
        operator: "greater",
        comparisonValue: 50,
        sensorId: 1,
        readingType: ReadingType.pressure,
      } as SDBSensorCondition);
      await conditions.loadAsync();
      assert.isTrue(conditions.evaluate("and", sensorList, outputList, now).result);
      assert.containsAllDeepKeys(
        conditions.evaluate("and", sensorList, outputList, now).conditions,
        {
          allOf: [
            {
              condition: {
                id: 1,
                kind: "sensor",
                readingType: ReadingType.temperature,
                sensorId: 1,
                comparisonValue: 50,
                operator: "equal",
                comparisonLookback: null,
              },
              result: true,
            },
            {
              condition: {
                id: 2,
                kind: "sensor",
                readingType: ReadingType.pressure,
                sensorId: 1,
                comparisonValue: 50,
                operator: "greater",
                comparisonLookback: null,
              },
              result: true,
            },
          ],
        },
      );

      //This one is false, but the previous one is true
      sensorConditions.push({
        automationId: 1,
        id: 3,
        groupType: "allOf",
        operator: "less",
        comparisonValue: 48,
        sensorId: 1,
        readingType: ReadingType.humidity,
      } as SDBSensorCondition);
      await conditions.loadAsync();
      assert.isFalse(conditions.evaluate("and", sensorList, outputList, now).result);
      assert.containsAllDeepKeys(
        conditions.evaluate("and", sensorList, outputList, now).conditions,
        {
          allOf: [
            {
              condition: {
                id: 1,
                kind: "sensor",
                readingType: ReadingType.temperature,
                sensorId: 1,
                comparisonValue: 50,
                operator: "equal",
                comparisonLookback: null,
              },
              result: true,
            },
            {
              condition: {
                id: 2,
                kind: "sensor",
                readingType: ReadingType.pressure,
                sensorId: 1,
                comparisonValue: 50,
                operator: "greater",
                comparisonLookback: null,
              },
              result: true,
            },
            {
              condition: {
                id: 3,
                kind: "sensor",
                readingType: ReadingType.humidity,
                sensorId: 1,
                comparisonValue: 48,
                operator: "less",
                comparisonLookback: null,
              },
              result: false,
            },
          ],
        },
      );

      // Clean up that last one
      sensorConditions.pop();

      // Add some output Conditions
      outputConditions.push({
        automationId: 1,
        id: 1,
        groupType: "anyOf",
        operator: "greaterOrEqual",
        comparisonValue: 50,
        outputId: 1,
      } as SDBOutputCondition);
      await conditions.loadAsync();
      assert.isTrue(conditions.evaluate("and", sensorList, outputList, now).result);
      assert.containsAllDeepKeys(
        conditions.evaluate("and", sensorList, outputList, now).conditions,
        {
          anyOf: [
            {
              condition: {
                id: 1,
                kind: "output",
                outputId: 1,
                comparisonValue: 50,
                operator: "greaterOrEqual",
                comparisonLookback: null,
              },
              result: true,
            },
          ],
        },
      );
      //This one is false, but the previous one is true
      outputConditions.push({
        automationId: 1,
        id: 2,
        groupType: "anyOf",
        operator: "notEqual",
        comparisonValue: 50,
        outputId: 1,
      } as SDBOutputCondition);
      await conditions.loadAsync();
      assert.isTrue(conditions.evaluate("and", sensorList, outputList, now).result);
      assert.containsAllDeepKeys(
        conditions.evaluate("and", sensorList, outputList, now).conditions,
        {
          anyOf: [
            {
              condition: {
                id: 1,
                kind: "output",
                outputId: 1,
                comparisonValue: 50,
                operator: "greaterOrEqual",
                comparisonLookback: null,
              },
              result: true,
            },
            {
              condition: {
                id: 2,
                kind: "output",
                outputId: 1,
                comparisonValue: 50,
                operator: "notEqual",
                comparisonLookback: null,
              },
              result: true,
            },
          ],
        },
      );

      // Add some time Conditions
      timeConditions.push({
        automationId: 1,
        id: 1,
        groupType: "oneOf",
        startTime: "12:00",
        endTime: null,
      } as SDBTimeCondition);
      await conditions.loadAsync();
      assert.isTrue(conditions.evaluate("and", sensorList, outputList, now).result);
      assert.containsAllDeepKeys(
        conditions.evaluate("and", sensorList, outputList, now).conditions,
        {
          oneOf: [
            {
              condition: {
                id: 1,
                kind: "time",
                startTime: "12:00",
                endTime: null,
                comparisonLookback: null,
              },
              result: true,
            },
          ],
        },
      );
      //This one is false, but the previous one is true
      timeConditions.push({
        automationId: 1,
        id: 2,
        groupType: "oneOf",
        startTime: "13:00",
        endTime: "14:00",
      } as SDBTimeCondition);
      await conditions.loadAsync();
      assert.isTrue(conditions.evaluate("and", sensorList, outputList, now).result);
      assert.containsAllDeepKeys(
        conditions.evaluate("and", sensorList, outputList, now).conditions,
        {
          oneOf: [
            { condition: { id: 1, kind: "time", startTime: "12:00", endTime: null }, result: true },
            {
              condition: { id: 2, kind: "time", startTime: "13:00", endTime: "14:00" },
              result: false,
            },
          ],
        },
      );
      //This one is also true (and should make this all return false)
      timeConditions.push({
        automationId: 1,
        id: 3,
        groupType: "oneOf",
        startTime: "16:00",
        endTime: "13:00",
      } as SDBTimeCondition);
      await conditions.loadAsync();
      assert.isFalse(conditions.evaluate("and", sensorList, outputList, now).result);

      //But evaluating as "or" should return true
      assert.isTrue(conditions.evaluate("or", sensorList, outputList, now).result);
      assert.containsAllDeepKeys(
        conditions.evaluate("or", sensorList, outputList, now).conditions,
        {
          oneOf: [
            { condition: { id: 1, kind: "time", startTime: "12:00", endTime: null }, result: true },
            {
              condition: { id: 2, kind: "time", startTime: "13:00", endTime: "14:00" },
              result: false,
            },
            {
              condition: { id: 3, kind: "time", startTime: "16:00", endTime: "13:00" },
              result: true,
            },
          ],
        },
      );
    });
  });

  // describe("addSensorConditionAsync", () => {
  //   it("should add a sensor condition to the conditions list", async () => {
  //     const sprootDB = createStubSprootDB();
  //     sprootDB.automations.conditions.addSensorConditionAsync.resolves(1);

  //     const conditions = new Conditions(1, sprootDB);
  //     await conditions.addSensorConditionAsync("allOf", "equal", 50, 1, ReadingType.temperature);

  //     assert.equal(conditions.groupedConditions.sensor.allOf.length, 1);
  //     assert.equal(conditions.allOf.length, 1);
  //     assert.equal(conditions.groupedConditions.sensor.allOf[0]?.id, 1);
  //     assert.equal(conditions.groupedConditions.sensor.allOf[0]?.groupType, "allOf");
  //     assert.equal(conditions.groupedConditions.sensor.allOf[0]?.operator, "equal");
  //     assert.equal(conditions.groupedConditions.sensor.allOf[0]?.comparisonValue, 50);
  //     assert.equal(conditions.groupedConditions.sensor.allOf[0]?.sensorId, 1);
  //     assert.equal(conditions.groupedConditions.sensor.allOf[0]?.readingType, ReadingType.temperature);
  //   });
  // });

  // describe("addOutputConditionAsync", () => {
  //   it("should add an output condition to the conditions list", async () => {
  //     const sprootDB = createStubSprootDB();
  //     sprootDB.automations.conditions.addOutputConditionAsync.resolves(1);

  //     const conditions = new Conditions(1, sprootDB);
  //     await conditions.addOutputConditionAsync("anyOf", "equal", 50, 1);

  //     assert.equal(conditions.groupedConditions.output.anyOf.length, 1);
  //     assert.equal(conditions.anyOf.length, 1);
  //     assert.equal(conditions.groupedConditions.output.anyOf[0]?.id, 1);
  //     assert.equal(conditions.groupedConditions.output.anyOf[0]?.groupType, "anyOf");
  //     assert.equal(conditions.groupedConditions.output.anyOf[0]?.operator, "equal");
  //     assert.equal(conditions.groupedConditions.output.anyOf[0]?.comparisonValue, 50);
  //     assert.equal(conditions.groupedConditions.output.anyOf[0]?.outputId, 1);
  //   });
  // });

  // describe("addTimeConditionAsync", () => {
  //   it("should add a time condition to the conditions list", async () => {
  //     const sprootDB = createStubSprootDB();
  //     sprootDB.automations.conditions.addTimeConditionAsync.resolves(1);

  //     const conditions = new Conditions(1, sprootDB);
  //     await conditions.addTimeConditionAsync("oneOf", "00:00", "01:00");

  //     assert.equal(conditions.groupedConditions.time.oneOf.length, 1);
  //     assert.equal(conditions.oneOf.length, 1);
  //     assert.equal(conditions.groupedConditions.time.oneOf[0]?.id, 1);
  //     assert.equal(conditions.groupedConditions.time.oneOf[0]?.groupType, "oneOf");
  //     assert.equal(conditions.groupedConditions.time.oneOf[0]?.startTime, "00:00");
  //     assert.equal(conditions.groupedConditions.time.oneOf[0]?.endTime, "01:00");
  //   });
  // });

  // describe("updateConditionAsync", () => {
  //   it("should update a sensorCondition", async () => {
  //     const sprootDB = createStubSprootDB();
  //     sprootDB.automations.conditions.updateSensorConditionAsync.resolves();

  //     const conditions = new Conditions(1, sprootDB);
  //     const sensorCondition = await conditions.addSensorConditionAsync("allOf", "equal", 50, 1, ReadingType.temperature);

  //     sensorCondition.groupType = "anyOf";
  //     sensorCondition.operator = "greater";
  //     sensorCondition.comparisonValue = 60;
  //     sensorCondition.sensorId = 2;
  //     sensorCondition.readingType = ReadingType.humidity;
  //     await conditions.updateConditionAsync(sensorCondition);

  //     assert.equal(conditions.groupedConditions.sensor.anyOf[0]?.groupType, "anyOf");
  //     assert.equal(conditions.groupedConditions.sensor.anyOf[0]?.operator, "greater");
  //     assert.equal(conditions.groupedConditions.sensor.anyOf[0]?.comparisonValue, 60);
  //     assert.equal(conditions.groupedConditions.sensor.anyOf[0]?.sensorId, 2);
  //     assert.equal(conditions.groupedConditions.sensor.anyOf[0]?.readingType, ReadingType.humidity);
  //   });

  //   it("should update an outputCondition", async () => {
  //     const sprootDB = createStubSprootDB();
  //     sprootDB.automations.conditions.updateOutputConditionAsync.resolves();

  //     const conditions = new Conditions(1, sprootDB);
  //     const outputCondition = await conditions.addOutputConditionAsync("allOf", "equal", 50, 1);

  //     outputCondition.groupType = "anyOf";
  //     outputCondition.operator = "greater";
  //     outputCondition.comparisonValue = 60;
  //     outputCondition.outputId = 2;
  //     await conditions.updateConditionAsync(outputCondition);

  //     assert.equal(conditions.groupedConditions.output.anyOf[0]?.groupType, "anyOf");
  //     assert.equal(conditions.groupedConditions.output.anyOf[0]?.operator, "greater");
  //     assert.equal(conditions.groupedConditions.output.anyOf[0]?.comparisonValue, 60);
  //     assert.equal(conditions.groupedConditions.output.anyOf[0]?.outputId, 2);
  //   });

  //   it("should update a timeCondition", async () => {
  //     const sprootDB = createStubSprootDB();
  //     sprootDB.automations.conditions.updateTimeConditionAsync.resolves();

  //     const conditions = new Conditions(1, sprootDB);
  //     const timeCondition = await conditions.addTimeConditionAsync("allOf", "00:00", "01:00");

  //     timeCondition.groupType = "anyOf";
  //     timeCondition.startTime = "01:00";
  //     timeCondition.endTime = null;
  //     await conditions.updateConditionAsync(timeCondition);

  //     assert.equal(conditions.groupedConditions.time.anyOf[0]?.groupType, "anyOf");
  //     assert.equal(conditions.groupedConditions.time.anyOf[0]?.startTime, "01:00");
  //     assert.equal(conditions.groupedConditions.time.anyOf[0]?.endTime, null);
  //   });
  // });

  // describe("deleteSensorConditionAsync", () => {
  //   it("should delete a sensorCondition", async () => {
  //     const sprootDB = createStubSprootDB();
  //     sprootDB.automations.conditions.addSensorConditionAsync.resolves(1);
  //     sprootDB.automations.conditions.deleteSensorConditionAsync.resolves();

  //     const conditions = new Conditions(1, sprootDB);
  //     const sensorCondition = await conditions.addSensorConditionAsync("allOf", "equal", 50, 1, ReadingType.temperature);

  //     await conditions.deleteSensorConditionAsync(sensorCondition.id);

  //     assert.equal(conditions.groupedConditions.sensor.allOf.length, 0);
  //     assert.equal(conditions.allOf.length, 0);
  //   });

  //   it("should not delete a sensorCondition that doesn't exist", async () => {
  //     const sprootDB = createStubSprootDB();
  //     sprootDB.automations.conditions.deleteSensorConditionAsync.resolves();

  //     const conditions = new Conditions(1, sprootDB);
  //     await conditions.deleteSensorConditionAsync(1);

  //     assert.equal(conditions.groupedConditions.sensor.allOf.length, 0);
  //     assert.equal(conditions.allOf.length, 0);
  //   });
  // });

  // describe("deleteOutputConditionAsync", () => {
  //   it("should delete an outputCondition", async () => {
  //     const sprootDB = createStubSprootDB();
  //     sprootDB.automations.conditions.addOutputConditionAsync.resolves(1);
  //     sprootDB.automations.conditions.deleteOutputConditionAsync.resolves();

  //     const conditions = new Conditions(1, sprootDB);
  //     const outputCondition = await conditions.addOutputConditionAsync("allOf", "equal", 50, 1);

  //     await conditions.deleteOutputConditionAsync(outputCondition.id);

  //     assert.equal(conditions.groupedConditions.output.allOf.length, 0);
  //     assert.equal(conditions.allOf.length, 0);
  //   });

  //   it("should not delete an outputCondition that doesn't exist", async () => {
  //     const sprootDB = createStubSprootDB();
  //     sprootDB.automations.conditions.deleteOutputConditionAsync.resolves();

  //     const conditions = new Conditions(1, sprootDB);
  //     await conditions.deleteOutputConditionAsync(1);

  //     assert.equal(conditions.groupedConditions.output.allOf.length, 0);
  //     assert.equal(conditions.allOf.length, 0);
  //   });
  // });

  // describe("deleteTimeConditionAsync", () => {
  //   it("should delete a timeCondition", async () => {
  //     const sprootDB = createStubSprootDB();
  //     sprootDB.automations.conditions.addTimeConditionAsync.resolves(1);
  //     sprootDB.automations.conditions.deleteTimeConditionAsync.resolves();

  //     const conditions = new Conditions(1, sprootDB);
  //     const timeCondition = await conditions.addTimeConditionAsync("allOf", "00:00", "01:00");

  //     await conditions.deleteTimeConditionAsync(timeCondition.id);

  //     assert.equal(conditions.groupedConditions.time.allOf.length, 0);
  //     assert.equal(conditions.allOf.length, 0);
  //   });

  //   it("should not delete a timeCondition that doesn't exist", async () => {
  //     const sprootDB = createStubSprootDB();
  //     sprootDB.automations.conditions.deleteTimeConditionAsync.resolves();

  //     const conditions = new Conditions(1, sprootDB);
  //     await conditions.deleteTimeConditionAsync(1);

  //     assert.equal(conditions.groupedConditions.time.allOf.length, 0);
  //     assert.equal(conditions.allOf.length, 0);
  //   });
  // });

  describe("loadAsync", () => {
    it("should load all conditions from the database", async () => {
      const conditionsRepo = createStubConditionsRepository();
      conditionsRepo.sensor.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          sensorId: 1,
          readingType: ReadingType.temperature,
          operator: "equal",
          comparisonValue: 50,
        } as SDBSensorCondition,
      ]);
      conditionsRepo.output.getAsync.resolves([
        {
          id: 1,
          groupType: "anyOf",
          outputId: 1,
          operator: "equal",
          comparisonValue: 50,
        } as SDBOutputCondition,
      ]);
      conditionsRepo.time.getAsync.resolves([
        { id: 1, groupType: "oneOf", startTime: "00:00", endTime: "01:00" } as SDBTimeCondition,
        { id: 2, groupType: "anyOf", startTime: "00:00", endTime: "01:00" } as SDBTimeCondition,
      ]);
      conditionsRepo.weekday.getAsync.resolves([
        { id: 1, groupType: "allOf", weekdays: 5 } as SDBWeekdayCondition,
        { id: 2, groupType: "anyOf", weekdays: 2 } as SDBWeekdayCondition,
      ]);
      conditionsRepo.weekday.getAsync.resolves([
        { id: 1, groupType: "allOf", weekdays: 5 } as SDBWeekdayCondition,
        { id: 2, groupType: "anyOf", weekdays: 2 } as SDBWeekdayCondition,
      ]);
      conditionsRepo.month.getAsync.resolves([
        { id: 1, groupType: "allOf", months: 3 } as SDBMonthCondition,
        { id: 2, groupType: "anyOf", months: 6 } as SDBMonthCondition,
      ]);
      conditionsRepo.dateRange.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startMonth: 1,
          startDate: 1,
          endMonth: 1,
          endDate: 31,
        } as SDBDateRangeCondition,
        {
          id: 2,
          groupType: "anyOf",
          startMonth: 2,
          startDate: 1,
          endMonth: 2,
          endDate: 28,
        } as SDBDateRangeCondition,
      ]);

      const conditions = new Conditions(1, conditionsRepo);
      await conditions.loadAsync();

      assert.equal(conditions.groupedConditions.sensor.allOf.length, 1);
      assert.equal(conditions.groupedConditions.sensor.allOf[0]?.id, 1);
      assert.equal(conditions.groupedConditions.sensor.allOf[0]?.groupType, "allOf");
      assert.equal(conditions.groupedConditions.sensor.allOf[0]?.sensorId, 1);
      assert.equal(
        conditions.groupedConditions.sensor.allOf[0]?.readingType,
        ReadingType.temperature,
      );
      assert.equal(conditions.groupedConditions.sensor.allOf[0]?.operator, "equal");
      assert.equal(conditions.groupedConditions.sensor.allOf[0]?.comparisonValue, 50);

      assert.equal(conditions.groupedConditions.output.anyOf.length, 1);
      assert.equal(conditions.groupedConditions.output.anyOf[0]?.id, 1);
      assert.equal(conditions.groupedConditions.output.anyOf[0]?.groupType, "anyOf");
      assert.equal(conditions.groupedConditions.output.anyOf[0]?.outputId, 1);
      assert.equal(conditions.groupedConditions.output.anyOf[0]?.operator, "equal");
      assert.equal(conditions.groupedConditions.output.anyOf[0]?.comparisonValue, 50);

      assert.equal(conditions.groupedConditions.time.oneOf.length, 1);
      assert.equal(conditions.groupedConditions.time.oneOf[0]?.id, 1);
      assert.equal(conditions.groupedConditions.time.oneOf[0]?.groupType, "oneOf");
      assert.equal(conditions.groupedConditions.time.oneOf[0]?.startTime, "00:00");
      assert.equal(conditions.groupedConditions.time.oneOf[0]?.endTime, "01:00");

      assert.equal(conditions.groupedConditions.time.anyOf.length, 1);
      assert.equal(conditions.groupedConditions.time.anyOf[0]?.id, 2);
      assert.equal(conditions.groupedConditions.time.anyOf[0]?.groupType, "anyOf");
      assert.equal(conditions.groupedConditions.time.anyOf[0]?.startTime, "00:00");
      assert.equal(conditions.groupedConditions.time.anyOf[0]?.endTime, "01:00");

      assert.equal(conditions.groupedConditions.weekday.allOf.length, 1);
      assert.equal(conditions.groupedConditions.weekday.allOf[0]?.id, 1);
      assert.equal(conditions.groupedConditions.weekday.allOf[0]?.groupType, "allOf");
      assert.equal(conditions.groupedConditions.weekday.allOf[0]?.weekdays, 5);

      assert.equal(conditions.groupedConditions.month.allOf.length, 1);
      assert.equal(conditions.groupedConditions.month.allOf[0]?.id, 1);
      assert.equal(conditions.groupedConditions.month.allOf[0]?.groupType, "allOf");
      assert.equal(conditions.groupedConditions.month.allOf[0]?.months, 3);

      assert.equal(conditions.groupedConditions.dateRange.allOf.length, 1);
      assert.equal(conditions.groupedConditions.dateRange.allOf[0]?.id, 1);
      assert.equal(conditions.groupedConditions.dateRange.allOf[0]?.groupType, "allOf");
      assert.equal(conditions.groupedConditions.dateRange.allOf[0]?.startMonth, 1);
      assert.equal(conditions.groupedConditions.dateRange.allOf[0]?.startDate, 1);
      assert.equal(conditions.groupedConditions.dateRange.allOf[0]?.endMonth, 1);
      assert.equal(conditions.groupedConditions.dateRange.allOf[0]?.endDate, 31);

      assert.equal(conditions.allOf.length, 4);
      assert.equal(conditions.anyOf.length, 5);
      assert.equal(conditions.oneOf.length, 1);
    });
  });

  describe("observed values", () => {
    async function createConditionsAsync(): Promise<Conditions> {
      const conditionsRepo = createStubConditionsRepository();
      conditionsRepo.sensor.getAsync.resolves([
        {
          automationId: 1,
          id: 1,
          groupType: "allOf",
          sensorId: 1,
          sensorName: "Bench",
          readingType: ReadingType.temperature,
          operator: "greater",
          comparisonValue: 25,
          comparisonLookback: null,
        },
      ] as SDBSensorCondition[]);
      conditionsRepo.output.getAsync.resolves([
        {
          automationId: 1,
          id: 2,
          groupType: "allOf",
          outputId: 1,
          operator: "equal",
          comparisonValue: 100,
          comparisonLookback: null,
        },
      ] as SDBOutputCondition[]);
      conditionsRepo.weekday.getAsync.resolves([
        { automationId: 1, id: 3, groupType: "anyOf", weekdays: 127 },
      ] as SDBWeekdayCondition[]);
      const conditions = new Conditions(1, conditionsRepo);
      await conditions.loadAsync();
      return conditions;
    }

    function createOutputList(value: number | null): OutputList {
      const outputList = sinon.createStubInstance(OutputList);
      if (value == null) {
        sinon.stub(outputList, "outputs").value({});
      } else {
        const output = sinon.createStubInstance(OutputBase);
        sinon.stub(output, "value").value(value);
        sinon.stub(outputList, "outputs").value({ 1: output });
      }
      return outputList;
    }

    it("reports each sensor and output condition's value and when it was read", async () => {
      const conditions = await createConditionsAsync();
      const readingTime = new Date("2026-12-19T10:00:00.000Z");
      const now = new Date("2026-12-19T10:00:30.000Z");
      const sensor = sinon.createStubInstance(SensorBase);
      sensor.lastReading = {
        temperature: "30.5",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      sensor.lastReadingTime = readingTime;
      const sensorList = sinon.createStubInstance(SensorList);
      sinon.stub(sensorList, "sensors").value({ 1: sensor });

      const { conditions: results } = conditions.evaluate(
        "and",
        sensorList,
        createOutputList(0),
        now,
      );

      assert.deepEqual(
        results.allOf.map(({ observedValue, observedAt }) => ({ observedValue, observedAt })),
        [
          { observedValue: 30.5, observedAt: readingTime.toISOString() },
          { observedValue: 0, observedAt: now.toISOString() },
        ],
      );
      assert.deepInclude(results.anyOf[0], { observedValue: null, observedAt: null });
    });

    it("reports nulls when there is no reading or output to compare", async () => {
      const conditions = await createConditionsAsync();
      const sensorList = sinon.createStubInstance(SensorList);
      sinon.stub(sensorList, "sensors").value({});

      const { conditions: results } = conditions.evaluate(
        "and",
        sensorList,
        createOutputList(null),
        new Date(),
      );

      for (const evaluation of results.allOf) {
        assert.deepInclude(evaluation, { result: false, observedValue: null, observedAt: null });
      }
    });

    it("keeps reporting a frozen reading's original time until it counts as missing", async () => {
      const conditions = await createConditionsAsync();
      const readingTime = new Date("2026-12-19T08:00:00.000Z");
      const sensor = sinon.createStubInstance(SensorBase);
      sensor.lastReading = {
        temperature: "30",
        humidity: "0",
        pressure: "0",
        moisture: "0",
        voltage: "0",
      };
      sensor.lastReadingTime = readingTime;
      const sensorList = sinon.createStubInstance(SensorList);
      sinon.stub(sensorList, "sensors").value({ 1: sensor });

      const evaluateAt = (time: string) =>
        conditions.evaluate("and", sensorList, createOutputList(0), new Date(time)).conditions
          .allOf[0]!;

      evaluateAt("2026-12-19T08:02:00Z");
      assert.deepInclude(evaluateAt("2026-12-19T08:04:00Z"), {
        observedValue: 30,
        observedAt: readingTime.toISOString(),
      });
      assert.deepInclude(evaluateAt("2026-12-19T09:00:00Z"), {
        result: false,
        observedValue: null,
        observedAt: null,
      });
    });
  });
});
