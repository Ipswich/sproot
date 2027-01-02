import { SensorConfiguration } from "./SensorConfiguration";
import { ISensorsRepository } from "../database/repositories/sensors/ISensorsRepository";
import { ESP32ConnectionRegistry } from "../esp32/ESP32ConnectionRegistry";
import { SensorBase } from "./base/SensorBase";
import winston from "winston";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { Subcontroller } from "../subcontrollers/Subcontroller";
import { Ads1115Gain } from "@sproot/common/esp32/Protocol";

export class ESP32_ADS1115 extends SensorBase {
  static readonly MAX_SENSOR_READ_TIME = 3500;
  readonly gain: Ads1115Gain;
  #esp32Connections: ESP32ConnectionRegistry;
  subcontroller: Subcontroller;

  static createInstanceAsync(
    configuration: SensorConfiguration,
    subcontroller: Subcontroller,
    readingType: ReadingType,
    gain: Ads1115Gain,
    sensorsRepository: ISensorsRepository,
    esp32Connections: ESP32ConnectionRegistry,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ): Promise<ESP32_ADS1115 | null> {
    const sensor = new ESP32_ADS1115(
      configuration,
      subcontroller,
      readingType,
      gain,
      sensorsRepository,
      esp32Connections,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      logger,
    );
    return sensor.initializeAsync(ESP32_ADS1115.MAX_SENSOR_READ_TIME);
  }

  private constructor(
    configuration: SensorConfiguration,
    subcontroller: Subcontroller,
    readingType: ReadingType,
    gain: Ads1115Gain,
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
      [readingType],
      logger,
    );
    this.gain = gain;
    this.#esp32Connections = esp32Connections;
    this.subcontroller = subcontroller;
  }

  override async takeReadingAsync(): Promise<void> {
    try {
      const reading = await ESP32_Ads1115Device.getReadingFromDeviceAsync(
        this.#esp32Connections,
        this.subcontroller.id,
        this.address,
        this.pin,
        this.gain,
      );
      this.lastReading[ReadingType.voltage] = ESP32_Ads1115Device.computeVoltage(
        reading,
        this.gain,
      ).toString();
      this.lastReadingTime = new Date();
    } catch (error) {
      this.logger.error("Failed to read ESP32_ADS1115 sensor", {
        ...this.logFields,
        err: error,
      });
    }
  }
}

export class ESP32_Ads1115Device {
  /**
   * Reads one channel and returns the raw 16-bit value. Sproot stores the pin as a string; the
   * device takes an integer.
   */
  static async getReadingFromDeviceAsync(
    esp32Connections: ESP32ConnectionRegistry,
    subcontrollerId: number,
    deviceAddress: string,
    pin: string | null,
    gain: Ads1115Gain,
  ): Promise<number> {
    const pinNumber = pin == null || !/^[0-3]$/.test(pin) ? NaN : Number(pin);
    if (isNaN(pinNumber)) {
      throw new Error(`Invalid pin: ${pin}. Must be one of '0', '1', '2', or '3'.`);
    }
    const { readings } = await esp32Connections.requestAsync(subcontrollerId, "ads1115Read", {
      address: deviceAddress,
      pin: pinNumber,
      gain,
    });
    return readings.raw;
  }

  static computeVoltage(raw: number, gain: Ads1115Gain): number {
    switch (gain) {
      case "2/3":
        return (raw * 6.144) / 32768;
      case "1":
        return (raw * 4.096) / 32768;
      case "2":
        return (raw * 2.048) / 32768;
      case "4":
        return (raw * 1.024) / 32768;
      case "8":
        return (raw * 0.512) / 32768;
      case "16":
        return (raw * 0.256) / 32768;
      default:
        throw new Error("Invalid gain value");
    }
  }
}
