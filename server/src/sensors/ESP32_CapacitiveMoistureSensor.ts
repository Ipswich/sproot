import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { Ads1115Gain } from "@sproot/common/esp32/Protocol";
import { ESP32_ADS1115, ESP32_Ads1115Device } from "./ESP32_ADS1115";
import { ISensorsRepository } from "../database/repositories/sensors/ISensorsRepository";
import { ESP32ConnectionRegistry } from "../esp32/ESP32ConnectionRegistry";
import { SDBSensor } from "@sproot/common/database/SDBSensor";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import winston from "winston";
import { SensorBase } from "./base/SensorBase";

export class ESP32_CapacitiveMoistureSensor extends SensorBase {
  static readonly GAIN: Ads1115Gain = "1";
  // Raw readings, from the range of a signed 16-bit integer. Lower readings are wetter.
  static readonly MAX_SENSOR_READING = 29000;
  static readonly MIN_SENSOR_READING = 10000;
  static readonly DEFAULT_LOW_CALIBRATION_VOLTAGE = 14000;
  static readonly DEFAULT_HIGH_CALIBRATION_VOLTAGE = 21000;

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
  ): Promise<ESP32_CapacitiveMoistureSensor | null> {
    const sensor = new ESP32_CapacitiveMoistureSensor(
      sdbSensor,
      subcontroller,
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
      [ReadingType.moisture],
      logger,
    );

    this.#esp32Connections = esp32Connections;
    this.subcontroller = subcontroller;
    this.lowCalibrationPoint = sdbSensor.lowCalibrationPoint;
    this.highCalibrationPoint = sdbSensor.highCalibrationPoint;
  }

  override async takeReadingAsync(): Promise<void> {
    try {
      const rawReading = await ESP32_Ads1115Device.getReadingFromDeviceAsync(
        this.#esp32Connections,
        this.subcontroller.id,
        this.address!,
        this.pin,
        ESP32_CapacitiveMoistureSensor.GAIN,
      );
      await this.#recalibrateAsync(rawReading);

      const normalizedReading = this.#normalizeRawReading(rawReading);
      if (isNaN(normalizedReading)) {
        this.logger.error("Sensor returned an invalid reading", {
          ...this.logFields,
          "sproot.sensor.reading.raw": rawReading,
          "sproot.sensor.reading.normalized": normalizedReading,
        });
        return;
      }

      this.lastReading[ReadingType.moisture] = String(normalizedReading);
      this.lastReadingTime = new Date();
    } catch (error) {
      this.logger.error("Failed to read sensor", {
        ...this.logFields,
        err: error,
      });
    }
  }

  #normalizeRawReading(rawReading: number) {
    const MAX_READINGS_COUNT = 10;
    const MAX_HISTORICAL_READING_AGE = 600000; // 10 minutes in milliseconds

    const rawAsPercentMoisture = this.#getPercentMoisture(rawReading);
    const historicalReadings = this.getCachedReadings(-MAX_READINGS_COUNT);

    // After a restart, the cached readings can be old.
    const now = new Date();
    const relevantReadings =
      (historicalReadings.moisture ?? [])
        .filter((reading) => {
          const readingTime = new Date(reading.logTime);
          return now.getTime() - readingTime.getTime() <= MAX_HISTORICAL_READING_AGE;
        })
        .map((reading) => parseFloat(reading.data)) ?? [];

    const filteredSum = relevantReadings.reduce((acc, reading) => acc + reading, 0);
    const averageReading = (filteredSum + rawAsPercentMoisture) / (relevantReadings.length + 1);
    if (isNaN(averageReading)) {
      this.logger.error("Average reading is NaN", {
        ...this.logFields,
        "sproot.sensor.reading.raw": rawReading,
        "sproot.sensor.reading.percent": rawAsPercentMoisture,
        "sproot.sensor.reading.historical_count": historicalReadings.moisture?.length ?? 0,
        "sproot.sensor.reading.relevant": relevantReadings,
        "sproot.sensor.reading.filtered_sum": filteredSum,
        "sproot.sensor.reading.average": averageReading,
      });
    }
    return averageReading;
  }

  async #recalibrateAsync(rawReading: number) {
    // The defaults give a wide range to start from, instead of one built up from the first
    // readings.
    let shouldUpdateCalibration = false;
    if (this.lowCalibrationPoint == null) {
      shouldUpdateCalibration = true;
      this.lowCalibrationPoint = ESP32_CapacitiveMoistureSensor.DEFAULT_LOW_CALIBRATION_VOLTAGE;
    }
    if (this.highCalibrationPoint == null) {
      shouldUpdateCalibration = true;
      this.highCalibrationPoint = ESP32_CapacitiveMoistureSensor.DEFAULT_HIGH_CALIBRATION_VOLTAGE;
    }

    if (rawReading < this.lowCalibrationPoint) {
      shouldUpdateCalibration = true;
      this.lowCalibrationPoint =
        rawReading < ESP32_CapacitiveMoistureSensor.MIN_SENSOR_READING
          ? ESP32_CapacitiveMoistureSensor.MIN_SENSOR_READING
          : rawReading;
    } else if (rawReading > this.highCalibrationPoint) {
      shouldUpdateCalibration = true;
      this.highCalibrationPoint =
        rawReading > ESP32_CapacitiveMoistureSensor.MAX_SENSOR_READING
          ? ESP32_CapacitiveMoistureSensor.MAX_SENSOR_READING
          : rawReading;
    }

    if (shouldUpdateCalibration) {
      this.logger.info(
        `${this.model} { id: ${this.id} } recalibrated. New low: ${this.lowCalibrationPoint}, new high: ${this.highCalibrationPoint}`,
      );
      await this.sensorsRepository.updateSensorCalibrationAsync(
        this.id,
        this.lowCalibrationPoint,
        this.highCalibrationPoint,
      );
    }
  }

  /**
   * Linear between the two calibration points. The sensors' real response is closer to a power curve,
   * which would need each one calibrated by hand.
   */
  #getPercentMoisture(rawReading: number): number {
    if (this.lowCalibrationPoint == null || this.highCalibrationPoint == null) {
      throw new Error(
        `Calibration points not set for ${this.model} { id: ${this.id} }. Please calibrate the sensor first.`,
      );
    }
    if (
      rawReading < ESP32_CapacitiveMoistureSensor.MIN_SENSOR_READING ||
      rawReading > ESP32_CapacitiveMoistureSensor.MAX_SENSOR_READING
    ) {
      throw new Error(
        `Invalid reading for ${this.model} { id: ${this.id} }: ${this.lastReading[ReadingType.moisture]}`,
      );
    }

    // Needs to be inverted - these sensors return a higher value when the soil is drier
    return (
      100 -
      ((rawReading - this.lowCalibrationPoint!) /
        (this.highCalibrationPoint! - this.lowCalibrationPoint!)) *
        100
    );
  }
}
