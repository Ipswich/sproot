import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { SensorConfiguration } from "../../SensorConfiguration";
import { Subcontroller } from "../../../subcontrollers/Subcontroller";
import { Models } from "@sproot/common/sensors/Models";
import type { ISensorsRepository } from "../../../database/repositories/sensors/ISensorsRepository";
import { ESP32ConnectionRegistry } from "../../../esp32/ESP32ConnectionRegistry";
import { ADS1115 } from "../../ADS1115";
import { BME280 } from "../../BME280";
import { CapacitiveMoistureSensor } from "../../CapacitiveMoistureSensor";
import { DS18B20 } from "../../DS18B20";
import { ESP32_ADS1115 } from "../../ESP32_ADS1115";
import { ESP32_BME280 } from "../../ESP32_BME280";
import { ESP32_CapacitiveMoistureSensor } from "../../ESP32_CapacitiveMoistureSensor";
import { ESP32_DS18B20 } from "../../ESP32_DS18B20";
import { createSensorAsync, SensorDependencies } from "../createSensor";

describe("createSensorAsync", function () {
  const subcontroller = { id: 7, name: "shed", hostName: "shed.local" } as Subcontroller;
  const sensor: SensorConfiguration = {
    id: 1,
    name: "probe",
    model: Models.BME280,
    subcontrollerId: 7,
    address: "0x48",
    color: "#000000",
    pin: "2",
    deviceZoneId: null,
    lowCalibrationPoint: null,
    highCalibrationPoint: null,
  };

  function createDependencies(): SensorDependencies {
    return {
      sensorsRepository: {
        getSensorReadingsAsync: async () => [],
        getBucketedSensorReadingsAsync: async () => [],
      } as Partial<ISensorsRepository> as ISensorsRepository,
      esp32Connections: sinon.createStubInstance(ESP32ConnectionRegistry),
      cacheAndLogger: [5, 5, 5, winston.createLogger({ silent: true })],
    };
  }

  async function getErrorAsync(row: SensorConfiguration): Promise<string> {
    try {
      await createSensorAsync(row, [subcontroller], createDependencies());
    } catch (error) {
      return (error as Error).message;
    }
    return "no error";
  }

  for (const [model, sensorClass] of [
    [Models.ADS1115, ADS1115],
    [Models.BME280, BME280],
    [Models.CAPACITIVE_MOISTURE_SENSOR, CapacitiveMoistureSensor],
    [Models.DS18B20, DS18B20],
    [Models.ESP32_ADS1115, ESP32_ADS1115],
    [Models.ESP32_BME280, ESP32_BME280],
    [Models.ESP32_CAPACITIVE_MOISTURE_SENSOR, ESP32_CapacitiveMoistureSensor],
    [Models.ESP32_DS18B20, ESP32_DS18B20],
  ] as const) {
    it(`creates a sensor for the model ${model}`, async function () {
      const created = await createSensorAsync(
        { ...sensor, model },
        [subcontroller],
        createDependencies(),
      );
      await created![Symbol.asyncDispose]();

      assert.isTrue(created instanceof sensorClass);
      assert.equal(created!.address, "0x48");
      assert.equal(created!.pin, "2");
      if ("subcontroller" in created!) {
        assert.equal(created.subcontroller, subcontroller);
      }
    });
  }

  for (const [model, name] of [
    [Models.ADS1115, "ADS1115 sensor"],
    [Models.BME280, "BME280 sensor"],
    [Models.CAPACITIVE_MOISTURE_SENSOR, "Capacitive Moisture Sensor"],
    [Models.DS18B20, "DS18B20 sensor"],
    [Models.ESP32_ADS1115, "ESP32 ADS1115 sensor"],
    [Models.ESP32_BME280, "ESP32 BME280 sensor"],
    [Models.ESP32_CAPACITIVE_MOISTURE_SENSOR, "ESP32 Capacitive Moisture Sensor"],
    [Models.ESP32_DS18B20, "ESP32 DS18B20 sensor"],
  ] as const) {
    it(`requires an address for the model ${model}`, async function () {
      assert.equal(
        await getErrorAsync({ ...sensor, model, address: "" }),
        `${name} address cannot be null`,
      );
    });
  }

  for (const [model, name] of [
    [Models.ADS1115, "ADS1115 sensor"],
    [Models.CAPACITIVE_MOISTURE_SENSOR, "Capacitive Moisture Sensor"],
    [Models.ESP32_ADS1115, "ESP32 ADS1115 sensor"],
    [Models.ESP32_CAPACITIVE_MOISTURE_SENSOR, "ESP32 Capacitive Moisture Sensor"],
  ] as const) {
    it(`requires a pin for the model ${model}`, async function () {
      assert.equal(
        await getErrorAsync({ ...sensor, model, pin: null }),
        `${name} pin cannot be null`,
      );
    });
  }

  for (const [model, name] of [
    [Models.ESP32_ADS1115, "ESP32 ADS1115"],
    [Models.ESP32_BME280, "ESP32 BME280"],
    [Models.ESP32_CAPACITIVE_MOISTURE_SENSOR, "ESP32 Capacitive Moisture Sensor"],
    [Models.ESP32_DS18B20, "ESP32 DS18B20"],
  ] as const) {
    it(`requires an existing subcontroller for the model ${model}`, async function () {
      assert.equal(
        await getErrorAsync({ ...sensor, model, subcontrollerId: null }),
        `${name} external address cannot be null`,
      );
      assert.equal(
        await getErrorAsync({ ...sensor, model, subcontrollerId: 99 }),
        `${name} references non-existent subcontrollerId 99.`,
      );
    });
  }

  it("rejects an unknown model", async function () {
    const model = "constructor" as SensorConfiguration["model"];
    assert.equal(
      await getErrorAsync({ ...sensor, model }),
      "Unrecognized sensor model constructor",
    );
  });
});
