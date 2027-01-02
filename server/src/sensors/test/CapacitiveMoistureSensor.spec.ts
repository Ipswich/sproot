import { CapacitiveMoistureSensor } from "../CapacitiveMoistureSensor";
import { Ads1115Device } from "../ADS1115";

import { ISensorsRepository } from "../../database/repositories/sensors/ISensorsRepository";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { SensorConfiguration } from "../SensorConfiguration";
import { Reading } from "../Reading";

import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { DeviceDataQueryRow } from "../../history/QueryTypes";

const mockSensorsRepo: ISensorsRepository = {
  getAllAsync: async () => [],
  getByIdAsync: async () => [],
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
    } as SensorConfiguration;

    sinon.stub(mockSensorsRepo, "getBucketedSensorReadingsAsync").resolves([
      {
        data: 1,
        metric: ReadingType.moisture,
        units: "%",
        logTime: new Date(),
      } as Reading,
      {
        data: 99,
        metric: ReadingType.moisture,
        units: "%",
        logTime: new Date(),
      } as Reading,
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
    } as SensorConfiguration;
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
      85.71428571428572, // calibrated value
    );
    openStub.resetHistory();

    // GetReading with cached values should average the readings
    const mockedReadings = [];
    const now = new Date().getTime() - 900000; // 15 minutes ago
    let i = 0;
    // 10 of these get loaded in, and of those, 5 are old and should not count
    for (i; i < 10; i++) {
      mockedReadings.push({
        data: i,
        metric: ReadingType.moisture,
        units: "%",
        logTime: new Date(now),
      } as Reading);
    }
    for (i; i < 15; i++) {
      mockedReadings.push({
        data: i,
        metric: ReadingType.moisture,
        units: "%",
        logTime: new Date(now + i * 60000),
      } as Reading);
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
      24.28571428571429, // calibrated value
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
      {
        id: 4,
        name: "moisture",
        model: "ADS1115",
        address: "0x48",
        pin: "0",
      } as SensorConfiguration,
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
        "sproot.sensor.reading_type": "moisture",
        "sproot.sensor.reading.raw": "NaN",
      }),
    );
  });

  it("clears the previous reading when a reading is invalid", async () => {
    const logger = {
      info: () => {},
      error: () => {},
      startTimer: () => ({ done: () => {} }) as winston.Profiler,
    } as unknown as winston.Logger;
    let rawReading = 15000;
    sinon.stub(Ads1115Device, "openAsync").resolves({
      measureAsync: async (_mux, _gain) => rawReading,
      [Symbol.asyncDispose]: async () => {},
    } as Ads1115Device);
    await using sensor = await CapacitiveMoistureSensor.createInstanceAsync(
      {
        id: 4,
        name: "moisture",
        model: "ADS1115",
        address: "0x48",
        pin: "0",
      } as SensorConfiguration,
      { ...mockSensorsRepo, updateSensorCalibrationAsync: sinon.stub().resolves() },
      5,
      5,
      5,
      logger,
    );
    await sensor!.takeReadingAsync();
    const readAt = sensor!.lastReadingTime;
    assert.isNumber(sensor!.lastReading[ReadingType.moisture]);

    rawReading = NaN;
    await sensor!.takeReadingAsync();

    assert.isUndefined(sensor!.lastReading[ReadingType.moisture]);
    assert.equal(sensor!.lastReadingTime, readAt);
  });
});
