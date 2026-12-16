import { ESP32_DS18B20 } from "../ESP32_DS18B20";
import { ISensorsRepository } from "../../database/repositories/sensors/ISensorsRepository";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { SDBReading } from "@sproot/common/database/SDBReading";
import { SDBSensor } from "@sproot/common/database/SDBSensor";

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

describe("ESP32_DS18B20.ts tests", function () {
  afterEach(() => {
    sinon.restore();
  });

  it("should create but not initialize a DS18B20 sensor", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    const mockSubcontroller = {
      id: 1,
      name: "sproot-device-7ab3",
      hostName: "sproot-device-7ab3.local",
    } as SDBSubcontroller;
    const mockDS18B20Data = {
      id: 1,
      name: "test sensor 1",
      model: "DS18B20",
      address: "28ff641e8016043c",
      subcontrollerId: 1,
    } as SDBSensor;
    sinon.stub(winston, "createLogger").callsFake(
      () =>
        ({
          info: () => {},
          error: () => {},
          startTimer: () => ({ done: () => {} }) as winston.Profiler,
        }) as unknown as winston.Logger,
    );
    const logger = winston.createLogger();

    await using ds18b20Sensor = await ESP32_DS18B20.createInstanceAsync(
      mockDS18B20Data,
      mockSubcontroller,
      mockSensorsRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );

    assert.isTrue(ds18b20Sensor instanceof ESP32_DS18B20);
    assert.equal(ds18b20Sensor!.id, mockDS18B20Data.id);
    assert.equal(ds18b20Sensor!.name, mockDS18B20Data.name);
    assert.equal(ds18b20Sensor!.model, mockDS18B20Data.model);
    assert.equal(ds18b20Sensor!.address, mockDS18B20Data.address);
    assert.equal(ds18b20Sensor!.units[ReadingType.temperature], "°C");
  });

  it("should get a reading from a DS18B20 sensor, gracefully handling errors", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    const mockSubcontroller = {
      id: 1,
      name: "sproot-device-7ab3",
      hostName: "sproot-device-7ab3.local",
    } as SDBSubcontroller;
    const mockDS18B20Data = {
      id: 1,
      name: "test sensor 1",
      model: "DS18B20",
      address: "28ff641e8016043c",
      subcontrollerId: 1,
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
    esp32Connections.requestAsync.resolves({ temperature: 20.437, address: "28ff641e8016043c" });

    await using ds18b20Sensor = await ESP32_DS18B20.createInstanceAsync(
      mockDS18B20Data,
      mockSubcontroller,
      mockSensorsRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );
    await ds18b20Sensor!.takeReadingAsync();

    assert.equal(ds18b20Sensor!.lastReading[ReadingType.temperature], String(20.437));
    assert.isTrue(
      esp32Connections.requestAsync.calledOnceWith(1, "ds18b20Read", {
        address: "28ff641e8016043c",
      }),
    );

    esp32Connections.requestAsync.rejects(
      new ESP32RequestError("not_connected", "sproot-device-7ab3.local is not connected"),
    );
    await using ds18b20Sensor2 = await ESP32_DS18B20.createInstanceAsync(
      mockDS18B20Data,
      mockSubcontroller,
      mockSensorsRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );

    await ds18b20Sensor2!.takeReadingAsync();
    assert.isUndefined(ds18b20Sensor2!.lastReading[ReadingType.temperature]);
    assert.isTrue(loggerSpy.calledOnce);
    loggerSpy.resetHistory();

    esp32Connections.requestAsync.rejects(
      new ESP32RequestError("not_found", "DS18B20 not connected at address 28ff641e8016043c"),
    );
    await using ds18b20Sensor4 = await ESP32_DS18B20.createInstanceAsync(
      mockDS18B20Data,
      mockSubcontroller,
      mockSensorsRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );

    await ds18b20Sensor4!.takeReadingAsync();
    assert.isUndefined(ds18b20Sensor4!.lastReading[ReadingType.temperature]);
    assert.isTrue(loggerSpy.calledOnce);
  });

  it("should get all DS18B20 addresses", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    esp32Connections.requestAsync.resolves({
      addresses: ["28ff641e8016043c", "28ff2c1e8016049a", "28ffb3c08016051e"],
    });
    const addresses = await ESP32_DS18B20.getAddressesAsync(esp32Connections, 4);

    assert.deepEqual(addresses, ["28ff641e8016043c", "28ff2c1e8016049a", "28ffb3c08016051e"]);
    assert.isTrue(esp32Connections.requestAsync.calledOnceWith(4, "ds18b20Addresses", {}));
  });

  it("should return no DS18B20 addresses when the request fails", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    esp32Connections.requestAsync.rejects(new ESP32RequestError("timeout", "no reply"));

    assert.deepEqual(await ESP32_DS18B20.getAddressesAsync(esp32Connections, 4), []);
  });

  it("should load cached readings from the database, initializing a sensor", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    const mockSubcontroller = {
      id: 1,
      name: "sproot-device-7ab3",
      hostName: "sproot-device-7ab3.local",
    } as SDBSubcontroller;
    const mockDS18B20Data = {
      id: 1,
      name: "test sensor 1",
      model: "DS18B20",
      address: "28ff641e8016043c",
      subcontrollerId: 1,
    } as SDBSensor;
    const recordsToLoad = 2;
    sinon.stub(mockSensorsRepo, "getBucketedSensorReadingsAsync").resolves([
      {
        data: "1",
        metric: ReadingType.temperature,
        units: "°C",
        logTime: new Date().toISOString(),
      } as SDBReading,
      {
        data: "2",
        metric: ReadingType.temperature,
        units: "°C",
        logTime: new Date(new Date().getTime() - 60000).toISOString(),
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

    await using ds18b20Sensor = await ESP32_DS18B20.createInstanceAsync(
      mockDS18B20Data,
      mockSubcontroller,
      mockSensorsRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );

    assert.equal(
      ds18b20Sensor!.getCachedReadings()[ReadingType.temperature]!.length,
      recordsToLoad,
    );
    assert.equal(ds18b20Sensor!.getCachedReadings()[ReadingType.temperature]![0]!.data, "1");
    assert.equal(ds18b20Sensor!.getCachedReadings()[ReadingType.temperature]![1]!.data, "2");
  });
});
