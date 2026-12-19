import { CapacitiveMoistureSensor } from "../CapacitiveMoistureSensor";
import { Ads1115Device } from "../ADS1115";

import { ISensorsRepository } from "../../database/repositories/sensors/ISensorsRepository";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { SDBSensor } from "@sproot/common/database/SDBSensor";
import { SDBReading } from "@sproot/common/database/SDBReading";

import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { DeviceDataQueryRow } from "@sproot/common/api/v2/QueryTypes";

const mockSensorsRepo: ISensorsRepository = {
  getAllAsync: async () => [],
  getByIdAsync: async () => [],
  getDS18B20AddressesAsync: async () => [],
  addAsync: async () => 1,
  updateAsync: async () => {},
  updateSensorCalibrationAsync: async () => {},
  deleteAsync: async () => {},
  addSensorReadingAsync: async () => {},
  getSensorReadingsAsync: async () => [],
  getBucketedSensorReadingsAsync: async () => [],
  getDataAsync: async () => ({
    xAxis: { field: "time", values: [] },
    data: {} as DeviceDataQueryRow,
  }),
};

describe("CapacitiveMoistureSensor.ts tests", function () {
  afterEach(() => {
    sinon.restore();
  });

  it("should initialize a CapacitiveMoistureSensor", async () => {
    const mockSensorData = {
      id: 1,
      name: "test sensor 1",
      model: "CAPACITIVE_MOISTURE_SENSOR",
      address: "0x48",
      pin: "0",
    } as SDBSensor;

    sinon.stub(mockSensorsRepo, "getBucketedSensorReadingsAsync").resolves([
      {
        data: "1",
        metric: ReadingType.moisture,
        units: "%",
        logTime: new Date().toISOString(),
      } as SDBReading,
      {
        data: "99",
        metric: ReadingType.moisture,
        units: "%",
        logTime: new Date().toISOString(),
      } as SDBReading,
    ]);

    sinon.stub(winston, "createLogger").callsFake(
      () =>
        ({
          info: () => {},
          error: () => {},
          startTimer: () => ({ done: () => {} }) as winston.Profiler,
        }) as unknown as winston.Logger,
    );
    const logger = winston.createLogger();

    sinon
      .stub(Ads1115Device, "openAsync")
      .resolves({ measureAsync: async (_mux, _gain) => 15000 } as Ads1115Device);

    await using sensor = await CapacitiveMoistureSensor.createInstanceAsync(
      mockSensorData,
      mockSensorsRepo,
      5,
      5,
      5,
      logger,
    );

    assert.isNotNull(sensor);
    assert.equal(sensor.id, mockSensorData.id);
    assert.equal(sensor.name, mockSensorData.name);
    assert.equal(sensor.model, mockSensorData.model);
    assert.equal(sensor.address, mockSensorData.address);
    assert.equal(sensor.pin, mockSensorData.pin);
    assert.equal(sensor.units[ReadingType.moisture], "%");
  });

  it("should take a reading from a CapacitiveMoistureSensor", async () => {
    const stubbedMockSensorsRepo: ISensorsRepository = {
      ...mockSensorsRepo,
      getSensorReadingsAsync: sinon.stub().resolves([]),
      getBucketedSensorReadingsAsync: sinon.stub().resolves(undefined),
      updateSensorCalibrationAsync: sinon.stub().resolves(undefined),
    };
    const mockReading = 15000;

    const mockADS1115Data = {
      id: 1,
      name: "test sensor 1",
      model: "ADS1115",
      address: "0x48",
      pin: "0",
    } as SDBSensor;
    const loggerSpy = sinon.spy();
    sinon.stub(winston, "createLogger").callsFake(
      () =>
        ({
          info: () => {},
          error: loggerSpy,
          startTimer: () => ({ done: () => {} }) as winston.Profiler,
        }) as unknown as winston.Logger,
    );

    const logger = winston.createLogger();
    const openStub = sinon.stub(Ads1115Device, "openAsync").resolves({
      measureAsync: async (_mux, _gain) => mockReading,
      [Symbol.asyncDispose]: async () => {},
    } as Ads1115Device);
    await using capacitiveMoistureSensor = await CapacitiveMoistureSensor.createInstanceAsync(
      mockADS1115Data,
      stubbedMockSensorsRepo,
      5,
      5,
      5,
      logger,
    );

    await capacitiveMoistureSensor!.takeReadingAsync();

    assert.isTrue(openStub.calledOnce);
    assert.equal(
      capacitiveMoistureSensor!.lastReading[ReadingType.moisture],
      String(85.71428571428572), // calibrated value
    );
    openStub.resetHistory();

    // GetReading with cached values should average the readings
    const mockedReadings = [];
    const now = new Date().getTime() - 900000; // 15 minutes ago
    let i = 0;
    // 10 of these get loaded in, and of those, 5 are old and should not count
    for (i; i < 10; i++) {
      mockedReadings.push({
        data: `${i}`,
        metric: ReadingType.moisture,
        units: "%",
        logTime: new Date(now).toISOString(),
      } as SDBReading);
    }
    for (i; i < 15; i++) {
      mockedReadings.push({
        data: `${i}`,
        metric: ReadingType.moisture,
        units: "%",
        logTime: new Date(now + i * 60000).toISOString(),
      } as SDBReading);
    }

    (stubbedMockSensorsRepo.getSensorReadingsAsync as sinon.SinonStub).resolves(mockedReadings);
    await using capacitiveMoistureSensor2 = await CapacitiveMoistureSensor.createInstanceAsync(
      mockADS1115Data,
      stubbedMockSensorsRepo,
      500,
      500,
      5,
      logger,
    );
    await capacitiveMoistureSensor2!.takeReadingAsync();
    assert.isTrue(openStub.calledOnce);
    assert.equal(
      capacitiveMoistureSensor2!.lastReading[ReadingType.moisture],
      String(24.28571428571429), // calibrated value
    );

    openStub.resetHistory();

    // GetReading throws an errror
    await using capacitiveMoistureSensor3 = await CapacitiveMoistureSensor.createInstanceAsync(
      mockADS1115Data,
      stubbedMockSensorsRepo,
      5,
      5,
      5,
      logger,
    );

    openStub.rejects(new Error("Failed to open sensor"));
    await capacitiveMoistureSensor3!.takeReadingAsync();
    assert.isUndefined(capacitiveMoistureSensor3!.lastReading[ReadingType.moisture]);
    assert.isTrue(loggerSpy.calledOnce);
    assert.isTrue(
      loggerSpy.calledWith("Failed to read sensor", {
        "sproot.sensor.id": 1,
        "sproot.sensor.model": "ADS1115",
        "sproot.sensor.address": "0x48",
        err: sinon.match.instanceOf(Error),
      }),
    );
  });

  it("logs an invalid reading with its values as fields", async () => {
    const loggerSpy = sinon.spy();
    const logger = {
      info: () => {},
      error: loggerSpy,
      startTimer: () => ({ done: () => {} }) as winston.Profiler,
    } as unknown as winston.Logger;
    sinon.stub(Ads1115Device, "openAsync").resolves({
      measureAsync: async (_mux, _gain) => NaN,
      [Symbol.asyncDispose]: async () => {},
    } as Ads1115Device);
    await using sensor = await CapacitiveMoistureSensor.createInstanceAsync(
      { id: 4, name: "moisture", model: "ADS1115", address: "0x48", pin: "0" } as SDBSensor,
      { ...mockSensorsRepo, updateSensorCalibrationAsync: sinon.stub().resolves() },
      5,
      5,
      5,
      logger,
    );

    await sensor!.takeReadingAsync();

    const sensorFields = {
      "sproot.sensor.id": 4,
      "sproot.sensor.model": "ADS1115",
      "sproot.sensor.address": "0x48",
    };
    assert.isUndefined(sensor!.lastReading[ReadingType.moisture]);
    assert.isTrue(
      loggerSpy.calledWithMatch("Average reading is NaN", {
        ...sensorFields,
        "sproot.sensor.reading.raw": NaN,
        "sproot.sensor.reading.historical_count": 0,
        "sproot.sensor.reading.relevant": [],
      }),
    );
    assert.isTrue(
      loggerSpy.calledWithMatch("Sensor returned an invalid reading", {
        ...sensorFields,
        "sproot.sensor.reading.raw": NaN,
        "sproot.sensor.reading.normalized": NaN,
      }),
    );
  });
});
