import winston from "winston";

import { SDBSensor } from "@sproot/common/database/SDBSensor";
import { ISensorsRepository } from "../database/repositories/sensors/ISensorsRepository";
import { ESP32ConnectionRegistry } from "../esp32/ESP32ConnectionRegistry";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { SensorBase } from "./base/SensorBase";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";

class ESP32_DS18B20 extends SensorBase {
  static readonly MAX_SENSOR_READ_TIME = 3500;
  #esp32Connections: ESP32ConnectionRegistry;
  subcontroller: SDBSubcontroller;

  static createInstanceAsync(
    sdbSensor: SDBSensor,
    subcontroller: SDBSubcontroller,
    sensorsRepository: ISensorsRepository,
    esp32Connections: ESP32ConnectionRegistry,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ): Promise<ESP32_DS18B20 | null> {
    const sensor = new ESP32_DS18B20(
      sdbSensor,
      subcontroller,
      sensorsRepository,
      esp32Connections,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      logger,
    );
    return sensor.initializeAsync(ESP32_DS18B20.MAX_SENSOR_READ_TIME);
  }

  private constructor(
    sdbSensor: SDBSensor,
    subcontroller: SDBSubcontroller,
    sensorsRepository: ISensorsRepository,
    esp32Connections: ESP32ConnectionRegistry,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ) {
    super(
      sdbSensor,
      sensorsRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      [ReadingType.temperature],
      logger,
    );
    this.#esp32Connections = esp32Connections;
    this.subcontroller = subcontroller;
  }

  override async takeReadingAsync(): Promise<void> {
    const profiler = this.logger.startTimer();
    try {
      const address = this.address;
      if (!address) throw new Error("Missing sensor address");
      const result = await this.#esp32Connections.requestAsync(
        this.subcontroller.id,
        "ds18b20Read",
        {
          address,
        },
      );
      this.lastReading[ReadingType.temperature] = String(result.temperature);
      this.lastReadingTime = new Date();
    } catch (err) {
      this.logger.error(
        `Failed to get reading for sensor {ESP32_DS18B20, id: ${this.id}, address: ${this.address}}. ${err}`,
        { ...this.logFields, err: err },
      );
    }
    profiler.done({
      message: `Reading time for sensor {ESP32_DS18B20, id: ${this.id}, address: ${this.address}}`,
      level: "debug",
    });
  }

  /** Lists the DS18B20 sensors on a subcontroller's bus, or an empty list when it cannot be asked. */
  static async getAddressesAsync(
    esp32Connections: ESP32ConnectionRegistry,
    subcontrollerId: number,
  ): Promise<string[]> {
    try {
      const result = await esp32Connections.requestAsync(subcontrollerId, "ds18b20Addresses", {});
      return result.addresses;
    } catch {
      return [];
    }
  }
}

export { ESP32_DS18B20 };
