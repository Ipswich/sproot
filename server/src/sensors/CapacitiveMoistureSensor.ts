import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { ADS1115, Ads1115Device } from "./ADS1115";
import { ISensorsRepository } from "../database/repositories/sensors/ISensorsRepository";
import { SDBSensor } from "@sproot/common/database/SDBSensor";
import winston from "winston";
import { SensorBase } from "./base/SensorBase";

export class CapacitiveMoistureSensor extends SensorBase {
  static readonly GAIN = "1";
  // Raw readings, from the range of a signed 16-bit integer. Lower readings are wetter.
  static readonly MAX_SENSOR_READING = 29000;
  static readonly MIN_SENSOR_READING = 10000;
  static readonly DEFAULT_LOW_CALIBRATION_VOLTAGE = 14000;
  static readonly DEFAULT_HIGH_CALIBRATION_VOLTAGE = 21000;

  static async createInstanceAsync(
    sdbSensor: SDBSensor,
    sensorsRepository: ISensorsRepository,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ): Promise<CapacitiveMoistureSensor | null> {
    const sensor = new CapacitiveMoistureSensor(
      sdbSensor,
      sensorsRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      logger,
    );
    return sensor.initializeAsync(ADS1115.MAX_SENSOR_READ_TIME);
  }

  private constructor(
    sdbSensor: SDBSensor,
    sensorsRepository: ISensorsRepository,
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

    this.lowCalibrationPoint = sdbSensor.lowCalibrationPoint;
    this.highCalibrationPoint = sdbSensor.highCalibrationPoint;
  }

  override async takeReadingAsync(): Promise<void> {
    try {
      const rawReading = await Ads1115Device.getRawReadingAsync(
        this.pin,
        Number(this.address),
        CapacitiveMoistureSensor.GAIN,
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

  async #recalibrateAsync(voltage: number) {
    // The defaults give a wide range to start from, instead of one built up from the first
    // readings.
    let shouldUpdateCalibration = false;
    if (this.lowCalibrationPoint == null) {
      shouldUpdateCalibration = true;
      this.lowCalibrationPoint = CapacitiveMoistureSensor.DEFAULT_LOW_CALIBRATION_VOLTAGE;
    }
    if (this.highCalibrationPoint == null) {
      shouldUpdateCalibration = true;
      this.highCalibrationPoint = CapacitiveMoistureSensor.DEFAULT_HIGH_CALIBRATION_VOLTAGE;
    }

    if (voltage < this.lowCalibrationPoint) {
      shouldUpdateCalibration = true;
      this.lowCalibrationPoint =
        voltage < CapacitiveMoistureSensor.MIN_SENSOR_READING
          ? CapacitiveMoistureSensor.MIN_SENSOR_READING
          : voltage;
    } else if (voltage > this.highCalibrationPoint) {
      shouldUpdateCalibration = true;
      this.highCalibrationPoint =
        voltage > CapacitiveMoistureSensor.MAX_SENSOR_READING
          ? CapacitiveMoistureSensor.MAX_SENSOR_READING
          : voltage;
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
      rawReading < CapacitiveMoistureSensor.MIN_SENSOR_READING ||
      rawReading > CapacitiveMoistureSensor.MAX_SENSOR_READING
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
