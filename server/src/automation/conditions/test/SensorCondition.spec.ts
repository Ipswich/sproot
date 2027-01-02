import { SensorList } from "../../../sensors/list/SensorList";
import { SensorBase } from "../../../sensors/base/SensorBase";
import { MISSING_READING_MILLISECONDS } from "@sproot/common/sensors/MissingReading";
import { SensorCondition } from "../SensorCondition";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import type { ConditionOperator } from "@sproot/common/automation/ConditionTypes";

import { assert } from "chai";
import sinon from "sinon";
import type { ISensorConditionsRepository } from "../../../database/repositories/automations/conditions/ISensorConditionsRepository";

describe("SensorCondition.ts tests", () => {
  describe("evaluate", () => {
    it("should return true or false, depending on the condition and comparator", () => {
      const sensorCondition = new SensorCondition(
        1,
        "allOf",
        1,
        ReadingType.temperature,
        "equal",
        50,
        null,
      );
      const sensorListMock = sinon.createStubInstance(SensorList);
      const sensorMock = sinon.createStubInstance(SensorBase);
      sinon.stub(sensorListMock, "sensors").value({ 1: sensorMock });

      sensorMock.lastReading = {
        temperature: 51,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isFalse(sensorCondition.evaluate(sensorListMock, new Date()));
      sensorMock.lastReading = {
        temperature: 50,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));

      sensorCondition.operator = "notEqual";
      assert.isFalse(sensorCondition.evaluate(sensorListMock, new Date()));
      sensorMock.lastReading = {
        temperature: 51,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));

      sensorCondition.operator = "greaterOrEqual";
      sensorMock.lastReading = {
        temperature: 50,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));
      sensorMock.lastReading = {
        temperature: 51,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));

      sensorCondition.operator = "greater";
      sensorMock.lastReading = {
        temperature: 50,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isFalse(sensorCondition.evaluate(sensorListMock, new Date()));
      sensorMock.lastReading = {
        temperature: 51,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));

      sensorCondition.operator = "lessOrEqual";
      sensorMock.lastReading = {
        temperature: 50,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));
      sensorMock.lastReading = {
        temperature: 49,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));

      sensorCondition.operator = "less";
      sensorMock.lastReading = {
        temperature: 50,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isFalse(sensorCondition.evaluate(sensorListMock, new Date()));
      sensorMock.lastReading = {
        temperature: 49,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));
    });

    it("tracks the most recent violation for lookback evaluation", async () => {
      const sensorCondition = new SensorCondition(
        1,
        "allOf",
        1,
        ReadingType.temperature,
        "greater",
        50,
        3,
      );
      const sensorListMock = sinon.createStubInstance(SensorList);
      const sensorMock = sinon.createStubInstance(SensorBase);
      const now = new Date();
      sinon.stub(sensorListMock, "sensors").value({ 1: sensorMock });
      const repository = {
        getMostRecentViolationAsync: sinon.stub().resolves(new Date(now.getTime() - 60_000)),
      } as Partial<ISensorConditionsRepository> as ISensorConditionsRepository;

      await sensorCondition.initializeLookbackStateAsync(repository, now);

      sensorMock.lastReading = {
        temperature: 51,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isFalse(sensorCondition.evaluate(sensorListMock, now));

      const expiredNow = new Date(now.getTime() + 4 * 60000);
      assert.isTrue(sensorCondition.evaluate(sensorListMock, expiredNow));

      sensorMock.lastReading = {
        temperature: 49,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      assert.isFalse(sensorCondition.evaluate(sensorListMock, expiredNow));
    });

    it("returns false in lookback mode when there is no current reading", async () => {
      const sensorCondition = new SensorCondition(
        1,
        "allOf",
        1,
        ReadingType.temperature,
        "greater",
        50,
        3,
      );
      const now = new Date();
      const repository = {
        getMostRecentViolationAsync: sinon.stub().resolves(null),
      } as Partial<ISensorConditionsRepository> as ISensorConditionsRepository;
      await sensorCondition.initializeLookbackStateAsync(repository, now);
      const sensorMock = sinon.createStubInstance(SensorBase);
      sensorMock.lastReading = {} as SensorBase["lastReading"];

      assert.isFalse(
        sensorCondition.evaluate(
          { sensors: {}, isReplacing: () => false } as unknown as SensorList,
          now,
        ),
      );
      assert.isFalse(
        sensorCondition.evaluate({ sensors: { 1: sensorMock } } as unknown as SensorList, now),
      );
    });
  });

  describe("when the sensor stops giving readings", () => {
    const start = new Date("2026-12-19T10:00:00Z");
    const minutesLater = (minutes: number) => new Date(start.getTime() + minutes * 60_000);

    function createCondition(operator: ConditionOperator, lookbackMinutes: number | null) {
      return new SensorCondition(
        1,
        "allOf",
        1,
        ReadingType.temperature,
        operator,
        18,
        lookbackMinutes,
      );
    }

    function createSensorList(temperature: number | undefined, lastReadingTime: Date | null) {
      const sensor = { lastReading: { temperature }, lastReadingTime };
      return { sensor, sensorList: { sensors: { 1: sensor } } as unknown as SensorList };
    }

    it("uses a reading until it is older than the limit", () => {
      const condition = createCondition("less", null);
      const { sensorList } = createSensorList(15, start);
      const limit = start.getTime() + MISSING_READING_MILLISECONDS;

      assert.isTrue(condition.evaluate(sensorList, new Date(limit)));
      assert.equal(condition.lastObservedValue, 15);

      assert.isFalse(condition.evaluate(sensorList, new Date(limit + 1)));
      assert.isNull(condition.lastObservedValue);
      assert.isNull(condition.lastObservedAt);
    });

    it("is not met by a missing reading, whatever the operator", () => {
      const readings: [ConditionOperator, number][] = [
        ["less", 15],
        ["lessOrEqual", 18],
        ["greater", 30],
        ["greaterOrEqual", 18],
        ["equal", 18],
        ["notEqual", 30],
      ];
      for (const [operator, temperature] of readings) {
        const condition = createCondition(operator, null);
        const { sensorList } = createSensorList(temperature, start);

        assert.isTrue(condition.evaluate(sensorList, start), operator);
        assert.isFalse(condition.evaluate(sensorList, minutesLater(6)), operator);
      }
    });

    it("is met again by the first good reading when it has no lookback", () => {
      const condition = createCondition("less", null);
      const { sensor, sensorList } = createSensorList(15, start);
      assert.isFalse(condition.evaluate(sensorList, minutesLater(6)));

      sensor.lastReadingTime = minutesLater(7);

      assert.isTrue(condition.evaluate(sensorList, minutesLater(7)));
      assert.equal(condition.lastObservedValue, 15);
      assert.equal(condition.lastObservedAt, sensor.lastReadingTime);
    });

    it("restarts the lookback when readings return", () => {
      const condition = createCondition("less", 10);
      const { sensor, sensorList } = createSensorList(15, start);
      assert.isTrue(condition.evaluate(sensorList, start));
      assert.isFalse(condition.evaluate(sensorList, minutesLater(20)));

      sensor.lastReadingTime = minutesLater(21);
      assert.isFalse(condition.evaluate(sensorList, minutesLater(21)));
      sensor.lastReadingTime = minutesLater(29);
      assert.isFalse(condition.evaluate(sensorList, minutesLater(29)));
      sensor.lastReadingTime = minutesLater(30);
      assert.isTrue(condition.evaluate(sensorList, minutesLater(30)));
    });

    it("keeps the lookback through a gap shorter than the limit", () => {
      const condition = createCondition("less", 10);
      const { sensor, sensorList } = createSensorList(15, start);
      assert.isTrue(condition.evaluate(sensorList, start));

      sensor.lastReading.temperature = undefined;
      assert.isFalse(condition.evaluate(sensorList, minutesLater(4)));

      sensor.lastReading.temperature = 15;
      sensor.lastReadingTime = minutesLater(5);
      assert.isTrue(condition.evaluate(sensorList, minutesLater(5)));
    });

    it("restarts the lookback when only its own reading type goes missing", () => {
      const condition = createCondition("less", 10);
      const { sensor, sensorList } = createSensorList(15, start);
      assert.isTrue(condition.evaluate(sensorList, start));

      sensor.lastReading.temperature = undefined;
      for (let minute = 1; minute <= 20; minute++) {
        sensor.lastReadingTime = minutesLater(minute);
        assert.isFalse(condition.evaluate(sensorList, minutesLater(minute)));
      }

      sensor.lastReading.temperature = 15;
      sensor.lastReadingTime = minutesLater(21);
      assert.isFalse(condition.evaluate(sensorList, minutesLater(21)));
      sensor.lastReadingTime = minutesLater(30);
      assert.isTrue(condition.evaluate(sensorList, minutesLater(30)));
    });

    it("restarts the lookback when its reading type was missing from the first evaluation", () => {
      const condition = createCondition("less", 10);
      const { sensor, sensorList } = createSensorList(undefined, start);
      assert.isFalse(condition.evaluate(sensorList, start));
      sensor.lastReadingTime = minutesLater(6);
      assert.isFalse(condition.evaluate(sensorList, minutesLater(6)));

      sensor.lastReading.temperature = 15;
      sensor.lastReadingTime = minutesLater(7);
      assert.isFalse(condition.evaluate(sensorList, minutesLater(7)));
    });

    it("restarts the lookback when a sensor takes longer than the limit to give its first reading", () => {
      const condition = createCondition("less", 10);
      const { sensor, sensorList } = createSensorList(undefined, null);
      assert.isFalse(condition.evaluate(sensorList, start));
      assert.isFalse(condition.evaluate(sensorList, minutesLater(6)));

      sensor.lastReading.temperature = 15;
      sensor.lastReadingTime = minutesLater(7);
      assert.isFalse(condition.evaluate(sensorList, minutesLater(7)));
      sensor.lastReadingTime = minutesLater(16);
      assert.isTrue(condition.evaluate(sensorList, minutesLater(16)));
    });

    it("keeps the lookback when a sensor gives its first reading within the limit", () => {
      const condition = createCondition("less", 10);
      const { sensor, sensorList } = createSensorList(undefined, null);
      assert.isFalse(condition.evaluate(sensorList, start));

      sensor.lastReading.temperature = 15;
      sensor.lastReadingTime = minutesLater(1);
      assert.isTrue(condition.evaluate(sensorList, minutesLater(1)));
    });
  });

  describe("lastObservedValue", () => {
    it("is the reading the last evaluation compared, or null when there was none", () => {
      const sensorCondition = new SensorCondition(
        1,
        "allOf",
        1,
        ReadingType.temperature,
        "greater",
        25,
        null,
      );
      const sensorListMock = sinon.createStubInstance(SensorList);
      const sensorMock = sinon.createStubInstance(SensorBase);
      sinon.stub(sensorListMock, "sensors").value({ 1: sensorMock });
      assert.isNull(sensorCondition.lastObservedValue);

      sensorMock.lastReading = {
        temperature: 21.5,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      sensorCondition.evaluate(sensorListMock, new Date());
      assert.equal(sensorCondition.lastObservedValue, 21.5);

      sensorMock.lastReading = {} as SensorBase["lastReading"];
      assert.isFalse(sensorCondition.evaluate(sensorListMock, new Date()));
      assert.isNull(sensorCondition.lastObservedValue);
    });
  });

  describe("lastObservedAt", () => {
    it("is the time of the reading the last evaluation compared, or null when there was none", () => {
      const sensorCondition = new SensorCondition(
        1,
        "allOf",
        1,
        ReadingType.temperature,
        "greater",
        25,
        null,
      );
      const sensorListMock = sinon.createStubInstance(SensorList);
      const sensorMock = sinon.createStubInstance(SensorBase);
      const sensors = sinon.stub(sensorListMock, "sensors").value({ 1: sensorMock });
      assert.isNull(sensorCondition.lastObservedAt);

      const readingTime = new Date("2026-12-19T10:00:00Z");
      sensorMock.lastReading = {
        temperature: 21.5,
        humidity: 49,
        pressure: 51,
        moisture: 0,
        voltage: 0,
      };
      sensorMock.lastReadingTime = readingTime;
      sensorCondition.evaluate(sensorListMock, new Date("2026-12-19T10:05:00Z"));
      assert.equal(sensorCondition.lastObservedAt, readingTime);

      sensorMock.lastReading = {} as SensorBase["lastReading"];
      sensorCondition.evaluate(sensorListMock, new Date());
      assert.isNull(sensorCondition.lastObservedAt);

      sensors.value({});
      sensorCondition.evaluate(sensorListMock, new Date());
      assert.isNull(sensorCondition.lastObservedAt);
    });
  });
});
