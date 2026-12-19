import { SensorList } from "../../../sensors/list/SensorList";
import { SensorBase } from "../../../sensors/base/SensorBase";
import { SensorCondition } from "../SensorCondition";
import { ReadingType } from "@sproot/common/sensors/ReadingType";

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
        temperature: "51",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      assert.isFalse(sensorCondition.evaluate(sensorListMock, new Date()));
      sensorMock.lastReading = {
        temperature: "50",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));

      sensorCondition.operator = "notEqual";
      assert.isFalse(sensorCondition.evaluate(sensorListMock, new Date()));
      sensorMock.lastReading = {
        temperature: "51",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));

      sensorCondition.operator = "greaterOrEqual";
      sensorMock.lastReading = {
        temperature: "50",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));
      sensorMock.lastReading = {
        temperature: "51",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));

      sensorCondition.operator = "greater";
      sensorMock.lastReading = {
        temperature: "50",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      assert.isFalse(sensorCondition.evaluate(sensorListMock, new Date()));
      sensorMock.lastReading = {
        temperature: "51",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));

      sensorCondition.operator = "lessOrEqual";
      sensorMock.lastReading = {
        temperature: "50",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));
      sensorMock.lastReading = {
        temperature: "49",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      assert.isTrue(sensorCondition.evaluate(sensorListMock, new Date()));

      sensorCondition.operator = "less";
      sensorMock.lastReading = {
        temperature: "50",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      assert.isFalse(sensorCondition.evaluate(sensorListMock, new Date()));
      sensorMock.lastReading = {
        temperature: "49",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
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
        temperature: "51",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
      };
      assert.isFalse(sensorCondition.evaluate(sensorListMock, now));

      const expiredNow = new Date(now.getTime() + 4 * 60000);
      assert.isTrue(sensorCondition.evaluate(sensorListMock, expiredNow));

      sensorMock.lastReading = {
        temperature: "49",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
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

      assert.isFalse(sensorCondition.evaluate({ sensors: {} } as unknown as SensorList, now));
      assert.isFalse(
        sensorCondition.evaluate({ sensors: { 1: sensorMock } } as unknown as SensorList, now),
      );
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
        temperature: "21.5",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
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
        temperature: "21.5",
        humidity: "49",
        pressure: "51",
        moisture: "0",
        voltage: "0",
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
