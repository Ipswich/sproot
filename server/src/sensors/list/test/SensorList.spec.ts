import { DS18B20 } from "../../DS18B20";
import type { ISensorsRepository } from "../../../database/repositories/sensors/ISensorsRepository";
import type { ISubcontrollersRepository } from "../../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { SensorConfiguration } from "../../SensorConfiguration";
import { Subcontroller } from "../../../subcontrollers/Subcontroller";
import { SensorList } from "../SensorList";

import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { ESP32ConnectionRegistry } from "../../../esp32/ESP32ConnectionRegistry";
import { ESP32_DS18B20 } from "../../ESP32_DS18B20";
import { ESP32_ADS1115, ESP32_Ads1115Device } from "../../ESP32_ADS1115";
import { Ads1115Device } from "../../ADS1115";
import { BME280 } from "../../BME280";
import { MemoryEventBus } from "../../../eventbus/MemoryEventBus";
import { Models } from "@sproot/common/sensors/Models";
import { MISSING_READING_MILLISECONDS } from "@sproot/common/sensors/MissingReading";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { SensorCondition } from "../../../automation/conditions/SensorCondition";

const createMockSensorsRepo = (): ISensorsRepository => ({
  getAllAsync: async () => [],
  getByIdAsync: async () => [],
  addAsync: async () => 1,
  updateAsync: async () => {},
  updateSensorCalibrationAsync: async () => {},
  deleteAsync: async () => {},
  addSensorReadingAsync: async () => {},
  getSensorReadingsAsync: async () => [],
  getBucketedSensorReadingsAsync: async () => [],
  getDataAsync: async () => ({ xAxis: { field: "time", values: [] }, data: null }),
});

const createMockSubcontrollersRepo = (): ISubcontrollersRepository => ({
  getAllAsync: async () => [],
  addAsync: async () => 0,
  updateAsync: async () => 0,
  deleteAsync: async () => 0,
  setPendingDeviceKeyAsync: async () => 0,
  promotePendingDeviceKeyAsync: async () => 0,
  confirmPendingHotspotPasswordAsync: async () => 0,
});

const mockSensorsRepo = createMockSensorsRepo();
const mockSubcontrollersRepo = createMockSubcontrollersRepo();

describe("SensorList.ts tests", function () {
  afterEach(() => {
    sinon.restore();
  });

  it("should create, update, and delete sensors without auto-adding DS18B20 devices", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    const getAllAsyncStub = sinon.stub(mockSensorsRepo, "getAllAsync").resolves([
      {
        id: 1,
        name: "test sensor 1",
        model: "BME280",
        address: "0x76",
      } as SensorConfiguration,
      {
        id: 2,
        name: "test sensor 2",
        model: "DS18B20",
        address: "28-00000",
      } as SensorConfiguration,
      {
        id: 3,
        name: "test sensor 3",
        model: "DS18B20",
        address: "28-00001",
      } as SensorConfiguration,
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
    const eventBus = new MemoryEventBus(logger);
    const addSensorSpy = sinon.spy(mockSensorsRepo, "addAsync");

    await using sensorList = await SensorList.createInstanceAsync(
      eventBus,
      mockSensorsRepo,
      mockSubcontrollersRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );

    assert.equal(addSensorSpy.callCount, 0);
    assert.equal(Object.keys(sensorList.sensors).length, 3);

    getAllAsyncStub.resolves([
      {
        id: 2,
        name: "2 rosnes tset",
        model: "DS18B20",
        address: "28-00000",
      } as SensorConfiguration,
      {
        id: 3,
        name: "test sensor 3",
        model: "DS18B20",
        address: "28-00001",
      } as SensorConfiguration,
    ]);
    await sensorList.regenerateAsync();
    assert.equal(Object.keys(sensorList.sensors).length, 2);
    assert.equal(sensorList.sensors["2"]!.name, "2 rosnes tset");
  });

  it("should replace a sensor whose model changed", async function () {
    const hosted: SensorConfiguration = {
      id: 1,
      name: "probe",
      model: Models.ESP32_ADS1115,
      subcontrollerId: 7,
      address: "0x48",
      color: "#000000",
      pin: "2",
      deviceZoneId: null,
      lowCalibrationPoint: null,
      highCalibrationPoint: null,
    };
    const getAllAsyncStub = sinon.stub(mockSensorsRepo, "getAllAsync").resolves([hosted]);
    sinon
      .stub(mockSubcontrollersRepo, "getAllAsync")
      .resolves([{ id: 7, name: "shed", hostName: "shed.local" } as Subcontroller]);
    const logger = {
      info: () => {},
      error: () => {},
      startTimer: () => ({ done: () => {} }) as winston.Profiler,
    } as unknown as winston.Logger;
    await using sensorList = await SensorList.createInstanceAsync(
      new MemoryEventBus(logger),
      mockSensorsRepo,
      mockSubcontrollersRepo,
      sinon.createStubInstance(ESP32ConnectionRegistry),
      5,
      5,
      5,
      logger,
    );
    const original = sensorList.sensors["1"]!;
    assert.isTrue(original instanceof ESP32_ADS1115);
    const dispose = sinon.spy(original, Symbol.asyncDispose);

    getAllAsyncStub.resolves([{ ...hosted, name: "renamed" }]);
    await sensorList.regenerateAsync();
    assert.strictEqual(sensorList.sensors["1"], original);
    assert.isTrue(dispose.notCalled);

    getAllAsyncStub.resolves([
      { ...hosted, model: Models.BME280, address: "0x76", subcontrollerId: null, pin: null },
    ]);
    await sensorList.regenerateAsync();

    assert.isTrue(dispose.calledOnce);
    assert.isTrue(sensorList.sensors["1"] instanceof BME280);
    const data = sensorList.sensorData["1"]!;
    assert.equal(data.model, Models.BME280);
    assert.equal(data.address, "0x76");
    assert.isNull(data.subcontrollerId);
    assert.isNull(data.pin);
  });

  describe("regenerateAsync", function () {
    const sensor: SensorConfiguration = {
      id: 1,
      name: "probe",
      model: Models.CAPACITIVE_MOISTURE_SENSOR,
      subcontrollerId: null,
      address: "0x48",
      color: "#000000",
      pin: "0",
      deviceZoneId: null,
      lowCalibrationPoint: 14000,
      highCalibrationPoint: 21000,
    };
    const otherSensor: SensorConfiguration = { ...sensor, id: 2, name: "other probe", pin: "1" };

    async function createListAsync(rows: SensorConfiguration[]) {
      const getAllAsyncStub = sinon.stub(mockSensorsRepo, "getAllAsync").resolves(rows);
      const logger = {
        info: () => {},
        error: sinon.spy(),
        startTimer: () => ({ done: () => {} }) as winston.Profiler,
      };
      const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
      const sensorList = await SensorList.createInstanceAsync(
        new MemoryEventBus(logger as unknown as winston.Logger),
        mockSensorsRepo,
        mockSubcontrollersRepo,
        esp32Connections,
        5,
        5,
        5,
        logger as unknown as winston.Logger,
      );
      return { sensorList, getAllAsyncStub, esp32Connections, logger };
    }

    it("applies a change saved while an update is running", async function () {
      const { sensorList, getAllAsyncStub } = await createListAsync([sensor]);
      await using _sensorList = sensorList;
      let finishRead!: (rows: SensorConfiguration[]) => void;
      getAllAsyncStub.onSecondCall().returns(
        new Promise((resolve) => {
          finishRead = resolve;
        }),
      );
      const first = sensorList.regenerateAsync();
      await new Promise((resolve) => setImmediate(resolve));

      getAllAsyncStub.resolves([{ ...sensor, name: "renamed" }]);
      const second = sensorList.regenerateAsync();
      finishRead([sensor]);
      await Promise.all([first, second]);

      assert.equal(sensorList.sensors["1"]!.name, "renamed");
    });

    it("logs an error when a deleted sensor cannot be disposed of", async function () {
      const { sensorList, getAllAsyncStub, logger } = await createListAsync([sensor]);
      await using _sensorList = sensorList;
      const dispose = sinon
        .stub(sensorList.sensors["1"]!, Symbol.asyncDispose)
        .rejects(new Error("stuck"));

      getAllAsyncStub.resolves([]);
      await sensorList.regenerateAsync();
      dispose.restore();

      assert.isTrue(logger.error.calledOnceWith("Could not delete sensor"));
    });

    it("updates the other sensors when one cannot be replaced", async function () {
      const { sensorList, getAllAsyncStub, logger } = await createListAsync([sensor, otherSensor]);
      await using _sensorList = sensorList;
      const original = sensorList.sensors["1"]!;
      const dispose = sinon.stub(original, Symbol.asyncDispose).rejects(new Error("stuck"));

      getAllAsyncStub.resolves([
        { ...sensor, model: Models.BME280, address: "0x76", pin: null },
        { ...otherSensor, name: "renamed" },
      ]);
      await sensorList.regenerateAsync();
      dispose.restore();

      assert.isTrue(logger.error.calledOnceWith("Could not replace sensor"));
      assert.strictEqual(sensorList.sensors["1"], original);
      assert.equal(sensorList.sensors["2"]!.name, "renamed");
    });

    for (const [field, change] of [
      ["pin", { pin: "2" }],
      ["address", { address: "0x49" }],
    ] as const) {
      it(`reads the new device when the ${field} changes`, async function () {
        const { sensorList, getAllAsyncStub } = await createListAsync([sensor]);
        await using _sensorList = sensorList;
        const read = sinon.stub(Ads1115Device, "getRawReadingAsync").resolves(15000);
        const original = sensorList.sensors["1"]!;
        const dispose = sinon.spy(original, Symbol.asyncDispose);
        const changed = { ...sensor, ...change };

        getAllAsyncStub.resolves([changed]);
        await sensorList.regenerateAsync();
        await sensorList.sensors["1"]!.takeReadingAsync();

        assert.isTrue(dispose.calledOnce);
        assert.notStrictEqual(sensorList.sensors["1"], original);
        assert.deepEqual(read.firstCall.args.slice(0, 2), [changed.pin, Number(changed.address)]);
        assert.equal(sensorList.sensors["1"]!.lowCalibrationPoint, 14000);
      });
    }

    it("loads the subcontrollers once for several new ESP32 sensors", async function () {
      const getSubcontrollers = sinon
        .stub(mockSubcontrollersRepo, "getAllAsync")
        .resolves([{ id: 7, name: "shed", hostName: "shed.local" } as Subcontroller]);
      const hosted = { ...sensor, model: Models.ESP32_ADS1115, subcontrollerId: 7 };

      const { sensorList } = await createListAsync([hosted, { ...hosted, id: 2, pin: "1" }]);
      await using _sensorList = sensorList;

      assert.hasAllKeys(sensorList.sensors, ["1", "2"]);
      assert.equal(getSubcontrollers.callCount, 1);
    });

    it("reads through the new subcontroller when it changes", async function () {
      sinon
        .stub(mockSubcontrollersRepo, "getAllAsync")
        .resolves([
          { id: 7, name: "shed", hostName: "shed.local" } as Subcontroller,
          { id: 8, name: "barn", hostName: "barn.local" } as Subcontroller,
        ]);
      const hosted = { ...sensor, model: Models.ESP32_ADS1115, subcontrollerId: 7 };
      const { sensorList, getAllAsyncStub, esp32Connections } = await createListAsync([hosted]);
      await using _sensorList = sensorList;

      getAllAsyncStub.resolves([{ ...hosted, subcontrollerId: 8 }]);
      await sensorList.regenerateAsync();
      await sensorList.sensors["1"]!.takeReadingAsync();

      assert.equal(esp32Connections.requestAsync.firstCall.args[0], 8);
    });

    it("recalibrates from changed calibration points", async function () {
      const { sensorList, getAllAsyncStub } = await createListAsync([sensor]);
      await using _sensorList = sensorList;
      sinon.stub(Ads1115Device, "getRawReadingAsync").resolves(24000);
      const updateCalibration = sinon.spy(mockSensorsRepo, "updateSensorCalibrationAsync");
      const changed = { ...sensor, lowCalibrationPoint: 12000, highCalibrationPoint: 23000 };

      getAllAsyncStub.resolves([changed]);
      await sensorList.updateSensorAsync(changed);
      await sensorList.sensors["1"]!.takeReadingAsync();

      assert.deepEqual(updateCalibration.args, [[1, 12000, 24000]]);
    });

    it("applies calibration points saved while the sensor is being replaced", async function () {
      const { sensorList, getAllAsyncStub } = await createListAsync([sensor]);
      await using _sensorList = sensorList;
      const moved = { ...sensor, pin: "2" };
      const edited = { ...moved, lowCalibrationPoint: 12000, highCalibrationPoint: 23000 };
      let finishCache!: () => void;
      sinon.stub(mockSensorsRepo, "getBucketedSensorReadingsAsync").returns(
        new Promise((resolve) => {
          finishCache = () => resolve([]);
        }),
      );

      getAllAsyncStub.resolves([moved]);
      const update = sensorList.regenerateAsync();
      await new Promise((resolve) => setImmediate(resolve));
      assert.isUndefined(sensorList.sensors["1"]);
      getAllAsyncStub.resolves([edited]);
      const edit = sensorList.updateSensorAsync(edited);
      await new Promise((resolve) => setImmediate(resolve));
      finishCache();
      await Promise.all([update, edit]);

      assert.equal(sensorList.sensors["1"]!.lowCalibrationPoint, 12000);
      assert.equal(sensorList.sensors["1"]!.highCalibrationPoint, 23000);
    });

    for (const model of [
      Models.CAPACITIVE_MOISTURE_SENSOR,
      Models.ESP32_CAPACITIVE_MOISTURE_SENSOR,
    ] as const) {
      it(`saves no calibration from a reading that ends after the ${model} was replaced`, async function () {
        sinon
          .stub(mockSubcontrollersRepo, "getAllAsync")
          .resolves([{ id: 7, name: "shed", hostName: "shed.local" } as Subcontroller]);
        const probe = { ...sensor, model, subcontrollerId: 7 };
        const { sensorList, getAllAsyncStub } = await createListAsync([probe]);
        await using _sensorList = sensorList;
        const updateCalibration = sinon.spy(mockSensorsRepo, "updateSensorCalibrationAsync");
        let finishReading!: () => void;
        const reading = new Promise<number>((resolve) => {
          finishReading = () => resolve(24000);
        });
        sinon.stub(Ads1115Device, "getRawReadingAsync").returns(reading);
        sinon.stub(ESP32_Ads1115Device, "getReadingFromDeviceAsync").returns(reading);
        const oldReading = sensorList.sensors["1"]!.takeReadingAsync();

        getAllAsyncStub.resolves([{ ...probe, pin: "2" }]);
        await sensorList.regenerateAsync();
        finishReading();
        await oldReading;

        assert.isTrue(updateCalibration.notCalled);
      });
    }

    it("keeps a recalibration made while an update is running", async function () {
      const { sensorList } = await createListAsync([sensor]);
      await using _sensorList = sensorList;
      sinon.stub(Ads1115Device, "getRawReadingAsync").resolves(24000);
      let finishRead!: () => void;
      sinon.stub(mockSubcontrollersRepo, "getAllAsync").returns(
        new Promise((resolve) => {
          finishRead = () => resolve([]);
        }),
      );

      const update = sensorList.regenerateAsync();
      await new Promise((resolve) => setImmediate(resolve));
      await sensorList.sensors["1"]!.takeReadingAsync();
      finishRead();
      await update;

      assert.equal(sensorList.sensors["1"]!.highCalibrationPoint, 24000);
    });

    it("keeps a sensor condition met until a replaced sensor gives a reading", async function () {
      const { sensorList, getAllAsyncStub } = await createListAsync([sensor]);
      await using _sensorList = sensorList;
      const read = sinon.stub(Ads1115Device, "getRawReadingAsync").resolves(14000);
      await sensorList.sensors["1"]!.takeReadingAsync();
      const condition = new SensorCondition(
        1,
        "allOf",
        1,
        ReadingType.moisture,
        "greater",
        50,
        null,
      );
      const now = Date.now();
      assert.isTrue(condition.evaluate(sensorList, new Date(now)));
      let finishCache!: () => void;
      sinon.stub(mockSensorsRepo, "getSensorReadingsAsync").returns(
        new Promise((resolve) => {
          finishCache = () => resolve([]);
        }),
      );

      getAllAsyncStub.resolves([{ ...sensor, pin: "2" }]);
      const update = sensorList.regenerateAsync();
      await new Promise((resolve) => setImmediate(resolve));
      const isMetDuringUpdate = condition.evaluate(sensorList, new Date(now + 1000));
      finishCache();
      await update;

      assert.isTrue(isMetDuringUpdate);
      assert.isTrue(condition.evaluate(sensorList, new Date(now + 2000)));
      const tooLate = new Date(now + MISSING_READING_MILLISECONDS + 1000);
      assert.isFalse(condition.evaluate(sensorList, tooLate));
      read.resolves(21000);
      await sensorList.sensors["1"]!.takeReadingAsync();
      assert.isFalse(condition.evaluate(sensorList, new Date()));

      getAllAsyncStub.resolves([]);
      await sensorList.regenerateAsync();
      assert.isFalse(condition.evaluate(sensorList, new Date()));
    });

    it("rounds the readings in sensorData and not the sensor's own", async function () {
      const { sensorList } = await createListAsync([sensor]);
      await using _sensorList = sensorList;
      sensorList.sensors["1"]!.lastReading.moisture = "45.6789123";

      assert.equal(sensorList.sensorData["1"]!.lastReading.moisture, "45.679");
      assert.equal(sensorList.sensors["1"]!.lastReading.moisture, "45.6789123");
    });
  });

  it("should return sensor data (no functions included in result)", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    const mockBME280Data = {
      id: 1,
      name: "test sensor 1",
      model: "BME280",
      address: "0x76",
    } as SensorConfiguration;
    sinon.stub(mockSensorsRepo, "getAllAsync").resolves([
      mockBME280Data,
      {
        id: 2,
        name: "test sensor 2",
        model: "DS18B20",
        address: "28-00000",
      } as SensorConfiguration,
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
    const eventBus = new MemoryEventBus(logger);
    await using sensorList = await SensorList.createInstanceAsync(
      eventBus,
      mockSensorsRepo,
      mockSubcontrollersRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );

    const sensorData = sensorList.sensorData;

    assert.equal(sensorData["1"]!["name"], "test sensor 1");
    assert.equal(sensorData["1"]!["model"], "BME280");
    assert.equal(sensorData["1"]!["address"], "0x76");
    assert.equal(sensorData["2"]!["name"], "test sensor 2");
    assert.equal(sensorData["2"]!["model"], "DS18B20");
    assert.equal(sensorData["2"]!["address"], "28-00000");
    assert.exists(sensorList.sensors["1"]!["sensorsRepository"]);
  });

  it("should add a sensor and return its new ID", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    sinon.stub(mockSensorsRepo, "getAllAsync").resolves([]);
    const addAsyncStub = sinon.stub(mockSensorsRepo, "addAsync").resolves(9);
    sinon.stub(winston, "createLogger").callsFake(
      () =>
        ({
          info: () => {},
          error: () => {},
          startTimer: () => ({ done: () => {} }) as winston.Profiler,
        }) as unknown as winston.Logger,
    );
    const logger = winston.createLogger();
    const eventBus = new MemoryEventBus(logger);
    await using sensorList = await SensorList.createInstanceAsync(
      eventBus,
      mockSensorsRepo,
      mockSubcontrollersRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );
    const newSensor: Omit<SensorConfiguration, "id"> = {
      name: "new sensor",
      model: Models.BME280,
      subcontrollerId: null,
      address: "0x77",
      color: "#000000",
      pin: null,
      deviceZoneId: 2,
      lowCalibrationPoint: null,
      highCalibrationPoint: null,
    };

    const newSensorId = await sensorList.addSensorAsync(newSensor);

    assert.equal(newSensorId, 9);
    assert.isTrue(addAsyncStub.calledOnceWithExactly(newSensor));
  });

  it("should handle errors when building sensors", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    const mockBME280Data = {
      id: 1,
      name: "test sensor 1",
      model: "BME280",
      address: "",
    } as SensorConfiguration;
    const mockDS18B20Data = {
      id: 2,
      name: "test sensor 2",
      model: "DS18B20",
      address: "",
    } as SensorConfiguration;
    const mockSensorData = {
      id: 3,
      name: "test sensor 3",
      model: "not a recognized model" as string,
      address: "",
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
    const eventBus = new MemoryEventBus(logger);

    const getSensorsStub = sinon.stub(mockSensorsRepo, "getAllAsync").resolves([mockBME280Data]);
    await using sensorList = await SensorList.createInstanceAsync(
      eventBus,
      mockSensorsRepo,
      mockSubcontrollersRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );

    mockBME280Data["address"] = "0x76";
    getSensorsStub.resolves([mockBME280Data, mockDS18B20Data]);
    await sensorList.regenerateAsync();

    mockDS18B20Data["address"] = "28-00000";
    getSensorsStub.resolves([mockBME280Data, mockDS18B20Data, mockSensorData]);
    await sensorList.regenerateAsync();

    assert.isTrue(loggerSpy.calledThrice);
  });

  it("should expose available sensor devices with shared pin filtering", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    const mockESP32DS18B20 = sinon.stub(ESP32_DS18B20, "getAddressesAsync");
    mockESP32DS18B20.callsFake(async (connections, subcontrollerId) => {
      if (connections === esp32Connections && subcontrollerId === 1) {
        return ["28ff641e80160001", "28ff641e80160002"];
      }
      return [];
    });
    const mockSensorData1 = {
      id: 1,
      name: "test sensor 1",
      model: "BME280",
      address: "0x76",
    } as SensorConfiguration;
    const mockSensorData2 = {
      id: 2,
      name: "test sensor 2",
      model: "ADS1115",
      address: "0x48",
      pin: "0",
    } as SensorConfiguration;
    const mockSensorData3 = {
      id: 3,
      name: "test sensor 3",
      model: "CAPACITIVE_MOISTURE_SENSOR",
      address: "0x48",
      pin: "2",
    } as SensorConfiguration;
    const mockSensorData4 = {
      id: 4,
      name: "test sensor 4",
      model: "DS18B20",
      address: "28-00000",
    } as SensorConfiguration;
    const mockSensorData5 = {
      id: 5,
      name: "test sensor 5",
      model: "ESP32_DS18B20",
      address: "28ff641e80160001",
      subcontrollerId: 1,
    } as SensorConfiguration;
    const mockSensorData6 = {
      id: 6,
      name: "test sensor 6",
      model: "ESP32_ADS1115",
      address: "0x49",
      pin: "1",
      subcontrollerId: 1,
    } as SensorConfiguration;
    sinon.stub(winston, "createLogger").callsFake(
      () =>
        ({
          info: () => {},
          error: () => {},
          startTimer: () => ({ done: () => {} }) as winston.Profiler,
        }) as unknown as winston.Logger,
    );
    const logger = winston.createLogger();
    const eventBus = new MemoryEventBus(logger);
    sinon.stub(mockSubcontrollersRepo, "getAllAsync").resolves([
      {
        id: 1,
        hostName: "sproot-device-7ab3.local",
        type: "ESP32",
        name: "Test ESP32",
        deviceKey: null,
        pendingDeviceKey: null,
        hotspotPassword: null,
      } as Subcontroller,
    ]);
    sinon
      .stub(mockSensorsRepo, "getAllAsync")
      .resolves([
        mockSensorData1,
        mockSensorData2,
        mockSensorData3,
        mockSensorData4,
        mockSensorData5,
        mockSensorData6,
      ]);
    sinon.stub(DS18B20, "getAddressesAsync").resolves(["28-00000", "28-00001"]);

    await using sensorList = await SensorList.createInstanceAsync(
      eventBus,
      mockSensorsRepo,
      mockSubcontrollersRepo,
      esp32Connections,
      5,
      5,
      5,
      logger,
    );

    assert.deepEqual(await sensorList.getAvailableDevices(Models.BME280), [
      {
        alias: null,
        address: "0x77",
        pins: null,
        subcontrollerId: null,
        externalId: null,
      },
    ]);

    assert.deepEqual(await sensorList.getAvailableDevices(Models.ADS1115, "0x48"), [
      {
        alias: null,
        address: "0x48",
        pins: ["1", "3"],
        subcontrollerId: null,
        externalId: null,
      },
    ]);

    assert.deepEqual(
      await sensorList.getAvailableDevices(Models.CAPACITIVE_MOISTURE_SENSOR, "0x48"),
      [
        {
          alias: null,
          address: "0x48",
          pins: ["1", "3"],
          subcontrollerId: null,
          externalId: null,
        },
      ],
    );

    assert.deepEqual(await sensorList.getAvailableDevices(Models.DS18B20), [
      {
        alias: null,
        address: "28-00001",
        pins: null,
        subcontrollerId: null,
        externalId: null,
      },
    ]);

    assert.deepEqual(
      await sensorList.getAvailableDevices(Models.ESP32_DS18B20, undefined, true, 1),
      [
        {
          alias: "Test ESP32",
          address: "28ff641e80160002",
          pins: null,
          subcontrollerId: 1,
          externalId: null,
        },
      ],
    );

    assert.deepEqual(await sensorList.getAvailableDevices(Models.ESP32_ADS1115, "0x49", true, 1), [
      {
        alias: null,
        address: "0x49",
        pins: ["0", "2", "3"],
        subcontrollerId: 1,
        externalId: null,
      },
    ]);
  });

  describe("updateDataStoresAsync", function () {
    it("resolves once every sensor has written its readings", async function () {
      const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
      sinon
        .stub(mockSensorsRepo, "getAllAsync")
        .resolves([
          { id: 1, name: "one", model: "BME280", address: "0x76" } as SensorConfiguration,
          { id: 2, name: "two", model: "BME280", address: "0x77" } as SensorConfiguration,
        ]);
      const logger = {
        info: () => {},
        error: () => {},
        debug: () => {},
        startTimer: () => ({ done: () => {} }),
      } as unknown as winston.Logger;
      await using sensorList = await SensorList.createInstanceAsync(
        new MemoryEventBus(logger),
        mockSensorsRepo,
        mockSubcontrollersRepo,
        esp32Connections,
        5,
        5,
        5,
        logger,
      );
      const writes = Object.values(sensorList.sensors).map((sensor) => {
        let finish!: () => void;
        sinon.stub(sensor, "updateDataStoresAsync").returns(
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
        );
        return () => finish();
      });
      assert.lengthOf(writes, 2);
      let done = false;

      const update = sensorList.updateDataStoresAsync().then(() => {
        done = true;
      });
      await new Promise((resolve) => setImmediate(resolve));
      assert.isFalse(done);
      writes[0]!();
      await new Promise((resolve) => setImmediate(resolve));
      assert.isFalse(done);
      writes[1]!();
      await update;

      assert.isTrue(done);
    });

    it("saves every sensor and then throws when one of them fails", async function () {
      const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
      sinon
        .stub(mockSensorsRepo, "getAllAsync")
        .resolves([
          { id: 1, name: "one", model: "BME280", address: "0x76" } as SensorConfiguration,
          { id: 2, name: "two", model: "BME280", address: "0x77" } as SensorConfiguration,
        ]);
      const logger = {
        info: () => {},
        error: () => {},
        debug: () => {},
        startTimer: () => ({ done: () => {} }),
      } as unknown as winston.Logger;
      await using sensorList = await SensorList.createInstanceAsync(
        new MemoryEventBus(logger),
        mockSensorsRepo,
        mockSubcontrollersRepo,
        esp32Connections,
        5,
        5,
        5,
        logger,
      );
      const [failing, working] = Object.values(sensorList.sensors);
      const failure = new Error("connection lost");
      sinon.stub(failing!, "updateDataStoresAsync").rejects(failure);
      const workingUpdate = sinon.stub(working!, "updateDataStoresAsync").resolves();

      let thrown: unknown;
      try {
        await sensorList.updateDataStoresAsync();
      } catch (error) {
        thrown = error;
      }

      assert.instanceOf(thrown, Error);
      assert.include(thrown.message, "1 of 2 failed");
      assert.equal(thrown.cause, failure);
      assert.isTrue(workingUpdate.calledOnce);
    });
  });
});
