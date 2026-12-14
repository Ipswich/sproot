import { ESP32_ADS1115, ESP32_Ads1115Device } from "../ESP32_ADS1115";

import { ISensorsRepository } from "../../database/repositories/sensors/ISensorsRepository";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { SDBSensor } from "@sproot/common/database/SDBSensor";
import { SDBReading } from "@sproot/common/database/SDBReading";

import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { ESP32ConnectionRegistry } from "../../esp32/ESP32ConnectionRegistry";
import { ESP32RequestError } from "../../esp32/ESP32Connection";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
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

describe("ESP32_ADS1115.ts tests", function () {
  afterEach(() => {
    sinon.restore();
  });
  it("should initialize an ESP32_ADS1115 sensor", async () => {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    const mockSubcontroller = {
      id: 1,
      name: "sproot-device-7ab3",
      hostName: "sproot-device-7ab3.local",
    } as SDBSubcontroller;
    const mockADS1115Data = {
      id: 1,
      name: "test sensor 1",
      model: "ESP32_ADS1115",
      address: "0x48",
      pin: "0",
    } as SDBSensor;
    sinon.stub(mockSensorsRepo, "getBucketedSensorReadingsAsync").resolves([
      {
        data: "1.23",
        metric: ReadingType.voltage,
        units: "V",
        logTime: new Date().toISOString(),
      } as SDBReading,
      {
        data: "2.34",
        metric: ReadingType.voltage,
        units: "V",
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

    await using ads1115Sensor = await ESP32_ADS1115.createInstanceAsync(
      mockADS1115Data,
      mockSubcontroller,
      ReadingType.voltage,
      "2/3",
      mockSensorsRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );

    assert.equal(ads1115Sensor!.getCachedReadings()[ReadingType.voltage]!.length, 2);
    assert.isTrue(ads1115Sensor instanceof ESP32_ADS1115);
    assert.equal(ads1115Sensor!.id, mockADS1115Data.id);
    assert.equal(ads1115Sensor!.name, mockADS1115Data.name);
    assert.equal(ads1115Sensor!.model, mockADS1115Data.model);
    assert.equal(ads1115Sensor!.address, mockADS1115Data.address);
    assert.equal(ads1115Sensor!.pin, mockADS1115Data.pin);
    assert.equal(ads1115Sensor!.units[ReadingType.voltage], "V");
  });

  it("should take a reading from an ESP32_ADS1115 sensor", async () => {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    const mockSubcontroller = {
      id: 1,
      name: "sproot-device-7ab3",
      hostName: "sproot-device-7ab3.local",
    } as SDBSubcontroller;
    esp32Connections.requestAsync.resolves({ readings: { raw: 1234, voltage: 0.2314 } });
    const mockADS1115Data = {
      id: 1,
      name: "test sensor 1",
      model: "ESP32_ADS1115",
      subcontrollerId: 1,
      address: "0x48",
      pin: "0",
    } as SDBSensor;
    const mockReading = 1234;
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

    await using ads1115Sensor = await ESP32_ADS1115.createInstanceAsync(
      mockADS1115Data,
      mockSubcontroller,
      ReadingType.voltage,
      "2/3",
      mockSensorsRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );

    await ads1115Sensor!.takeReadingAsync();

    assert.isTrue(
      esp32Connections.requestAsync.calledOnceWith(1, "ads1115Read", {
        address: "0x48",
        pin: 0,
        gain: "2/3",
      }),
    );
    assert.equal(
      ads1115Sensor!.lastReading[ReadingType.voltage],
      String(ESP32_Ads1115Device.computeVoltage(mockReading, "2/3")),
    );

    // GetReading throws an errror
    await using ads1115Sensor2 = await ESP32_ADS1115.createInstanceAsync(
      mockADS1115Data,
      mockSubcontroller,
      ReadingType.voltage,
      "2/3",
      mockSensorsRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );
    esp32Connections.requestAsync.rejects(new ESP32RequestError("device_error", "read failed"));

    await ads1115Sensor2!.takeReadingAsync();
    assert.isUndefined(ads1115Sensor2!.lastReading[ReadingType.voltage]);
    assert.isTrue(loggerSpy.calledOnce);
  });

  it("should reject a pin that is not 0 to 3 without sending a request", async () => {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);

    for (const pin of ["4", "-1", "a", "01", "", null]) {
      const error = await ESP32_Ads1115Device.getReadingFromDeviceAsync(
        esp32Connections,
        1,
        "0x48",
        pin,
        "1",
      ).then(
        () => undefined,
        (rejection: Error) => rejection,
      );
      assert.include(error?.message, "Invalid pin", `pin ${pin}`);
    }
    assert.isTrue(esp32Connections.requestAsync.notCalled);
  });
});
