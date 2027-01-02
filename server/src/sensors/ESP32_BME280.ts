import { SensorConfiguration } from "./SensorConfiguration";
import { ESP32ConnectionRegistry } from "../esp32/ESP32ConnectionRegistry";
import { ISensorsRepository } from "../database/repositories/sensors/ISensorsRepository";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { SensorBase } from "./base/SensorBase";
import winston from "winston";
import { Subcontroller } from "../subcontrollers/Subcontroller";

class ESP32_BME280 extends SensorBase {
  static readonly MAX_SENSOR_READ_TIME = 3500;
  #esp32Connections: ESP32ConnectionRegistry;
  subcontroller: Subcontroller;

  static createInstanceAsync(
    configuration: SensorConfiguration,
    subcontroller: Subcontroller,
    sensorsRepository: ISensorsRepository,
    esp32Connections: ESP32ConnectionRegistry,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ): Promise<ESP32_BME280 | null> {
    const sensor = new ESP32_BME280(
      configuration,
      subcontroller,
      sensorsRepository,
      esp32Connections,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      logger,
    );
    return sensor.initializeAsync(ESP32_BME280.MAX_SENSOR_READ_TIME);
  }

  private constructor(
    configuration: SensorConfiguration,
    subcontroller: Subcontroller,
    sensorsRepository: ISensorsRepository,
    esp32Connections: ESP32ConnectionRegistry,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ) {
    super(
      configuration,
      sensorsRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      [ReadingType.humidity, ReadingType.temperature, ReadingType.pressure],
      logger,
    );

    this.#esp32Connections = esp32Connections;
    this.subcontroller = subcontroller;
  }

  override async takeReadingAsync(): Promise<void> {
    const profiler = this.logger.startTimer();
    try {
      if (!this.address) throw new Error("Missing sensor address");
      const { readings } = await this.#esp32Connections.requestAsync(
        this.subcontroller.id,
        "bme280Read",
        { address: this.address },
      );
      this.lastReading[ReadingType.temperature] = String(readings.temperature);
      this.lastReading[ReadingType.humidity] = String(readings.humidity);
      this.lastReading[ReadingType.pressure] = String(readings.pressure);
      this.lastReadingTime = new Date();
    } catch (err) {
      this.lastReading[ReadingType.temperature] = undefined;
      this.lastReading[ReadingType.humidity] = undefined;
      this.lastReading[ReadingType.pressure] = undefined;
      this.logger.error("Failed to read ESP32_BME280 sensor", {
        ...this.logFields,
        err: err,
      });
    }
    profiler.done({
      message: `Reading time for sensor {ESP32_BME280, id: ${this.id}, address: ${this.address}`,
      level: "debug",
    });
  }
}

export { ESP32_BME280 };
