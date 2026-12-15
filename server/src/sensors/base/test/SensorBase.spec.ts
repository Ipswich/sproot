import { assert } from "chai";
import winston from "winston";
import { SDBSensor } from "@sproot/common/database/SDBSensor";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { ISensorsRepository } from "../../../database/repositories/sensors/ISensorsRepository";
import { SensorBase, sensorLogFields } from "../SensorBase";

class TestSensor extends SensorBase {
  constructor(sdbSensor: Partial<SDBSensor>) {
    super(
      sdbSensor as SDBSensor,
      {} as ISensorsRepository,
      5,
      5,
      5,
      [ReadingType.temperature],
      {} as winston.Logger,
    );
  }

  override async takeReadingAsync(): Promise<void> {}
}

describe("SensorBase", () => {
  describe("sensorLogFields", () => {
    it("identifies a sensor from its database row", () => {
      const fields = sensorLogFields({
        id: 4,
        model: "BME280",
        address: "0x77",
        subcontrollerId: null,
      });

      assert.deepEqual(fields, {
        "sproot.sensor.id": 4,
        "sproot.sensor.model": "BME280",
        "sproot.sensor.address": "0x77",
      });
    });
  });

  describe("logFields", () => {
    it("identifies the sensor, its address and its subcontroller", () => {
      const sensor = new TestSensor({
        id: 7,
        model: "ESP32_BME280",
        address: "0x76",
        subcontrollerId: 2,
      });

      assert.deepEqual(sensor.logFields, {
        "sproot.sensor.id": 7,
        "sproot.sensor.model": "ESP32_BME280",
        "sproot.sensor.address": "0x76",
        "sproot.subcontroller.id": 2,
      });
    });

    it("leaves out the address and subcontroller when the sensor has none", () => {
      const sensor = new TestSensor({
        id: 3,
        model: "CAPACITIVE_MOISTURE_SENSOR",
        address: null,
        subcontrollerId: null,
      });

      assert.deepEqual(sensor.logFields, {
        "sproot.sensor.id": 3,
        "sproot.sensor.model": "CAPACITIVE_MOISTURE_SENSOR",
      });
    });
  });
});
