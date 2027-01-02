import { ESP32_CapacitiveMoistureSensor } from "../ESP32_CapacitiveMoistureSensor";

import { ISensorsRepository } from "../../database/repositories/sensors/ISensorsRepository";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { SensorConfiguration } from "../SensorConfiguration";
import { Reading } from "../Reading";
import { ESP32_Ads1115Device } from "../ESP32_ADS1115";

import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { ESP32ConnectionRegistry } from "../../esp32/ESP32ConnectionRegistry";
import { ESP32RequestError } from "../../esp32/ESP32Connection";
import { Subcontroller } from "../../subcontrollers/Subcontroller";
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

describe("ESP32_CapacitiveMoistureSensor.ts tests", function () {
  afterEach(() => {
    sinon.restore();
  });

  it("should initialize an ESP32_CapacitiveMoistureSensor", async () => {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    const mockSubcontroller = {
      id: 1,
      name: "sproot-device-7ab3",
      hostName: "sproot-device-7ab3.local",
    } as Subcontroller;
    const mockSensorData = {
      id: 1,
      name: "test sensor 1",
      model: "CAPACITIVE_MOISTURE_SENSOR",
      subcontrollerId: 1,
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

    await using sensor = await ESP32_CapacitiveMoistureSensor.createInstanceAsync(
      mockSensorData,
      mockSubcontroller,
      mockSensorsRepo,
      esp32Connections,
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
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    const mockSubcontroller = {
      id: 1,
      name: "sproot-device-7ab3",
      hostName: "sproot-device-7ab3.local",
    } as Subcontroller;
    const stubbedMockSensorsRepo: ISensorsRepository = {
      ...mockSensorsRepo,
      getSensorReadingsAsync: sinon.stub().resolves([]),
      getBucketedSensorReadingsAsync: sinon.stub().resolves(undefined),
      updateSensorCalibrationAsync: sinon.stub().resolves(undefined),
    };
    const mockReading = 15000;
    esp32Connections.requestAsync.resolves({
      readings: {
        raw: mockReading,
        voltage: ESP32_Ads1115Device.computeVoltage(mockReading, "1"),
      },
    });

    const mockADS1115Data = {
      id: 1,
      name: "test sensor 1",
      subcontrollerId: 1,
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
    await using capacitiveMoistureSensor = await ESP32_CapacitiveMoistureSensor.createInstanceAsync(
      mockADS1115Data,
      mockSubcontroller,
      stubbedMockSensorsRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );

    await capacitiveMoistureSensor!.takeReadingAsync();

    assert.isTrue(
      esp32Connections.requestAsync.calledOnceWith(1, "ads1115Read", {
        address: "0x48",
        pin: 0,
        gain: "1",
      }),
    );
    assert.equal(
      capacitiveMoistureSensor!.lastReading[ReadingType.moisture],
      85.71428571428572, // calibrated value
    );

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
    await using capacitiveMoistureSensor2 =
      await ESP32_CapacitiveMoistureSensor.createInstanceAsync(
        mockADS1115Data,
        mockSubcontroller,
        stubbedMockSensorsRepo,
        esp32Connections,
        500,
        500,
        5,
        logger,
      );
    await capacitiveMoistureSensor2!.takeReadingAsync();
    assert.equal(esp32Connections.requestAsync.callCount, 2);
    assert.equal(
      capacitiveMoistureSensor2!.lastReading[ReadingType.moisture],
      24.28571428571429, // calibrated value
    );

    // GetReading throws an errror
    await using capacitiveMoistureSensor3 =
      await ESP32_CapacitiveMoistureSensor.createInstanceAsync(
        mockADS1115Data,
        mockSubcontroller,
        stubbedMockSensorsRepo,
        esp32Connections,
        5,
        5,
        5,
        logger,
      );

    esp32Connections.requestAsync.rejects(new ESP32RequestError("device_error", "read failed"));
    await capacitiveMoistureSensor3!.takeReadingAsync();
    assert.isUndefined(capacitiveMoistureSensor3!.lastReading[ReadingType.moisture]);
    assert.isTrue(loggerSpy.calledOnce);
  });

  it("clears the previous reading when a reading is invalid", async () => {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    esp32Connections.requestAsync.resolves({
      readings: { raw: 15000, voltage: ESP32_Ads1115Device.computeVoltage(15000, "1") },
    });
    const logger = {
      info: () => {},
      error: () => {},
      startTimer: () => ({ done: () => {} }) as winston.Profiler,
    } as unknown as winston.Logger;
    await using sensor = await ESP32_CapacitiveMoistureSensor.createInstanceAsync(
      {
        id: 1,
        name: "moisture",
        subcontrollerId: 1,
        model: "ESP32_CAPACITIVE_MOISTURE_SENSOR",
        address: "0x48",
        pin: "0",
      } as SensorConfiguration,
      { id: 1, name: "host", hostName: "host.local" } as Subcontroller,
      { ...mockSensorsRepo, updateSensorCalibrationAsync: sinon.stub().resolves() },
      esp32Connections,
      5,
      5,
      5,
      logger,
    );
    await sensor!.takeReadingAsync();
    const readAt = sensor!.lastReadingTime;
    assert.isNumber(sensor!.lastReading[ReadingType.moisture]);

    esp32Connections.requestAsync.resolves({ readings: { raw: NaN, voltage: NaN } });
    await sensor!.takeReadingAsync();

    assert.isUndefined(sensor!.lastReading[ReadingType.moisture]);
    assert.equal(sensor!.lastReadingTime, readAt);
  });
});
