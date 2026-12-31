import { ISensorsRepository } from "../../database/repositories/sensors/ISensorsRepository";
import { SDBReading } from "@sproot/common/database/SDBReading";
import { SDBSensor } from "@sproot/common/database/SDBSensor";
import { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { ReadingType, Units } from "@sproot/common/sensors/ReadingType";
import winston from "winston";
import { SensorCache } from "./SensorCache";
import { Models } from "@sproot/common/sensors/Models";
import {
  Outcome,
  recordSensorRead,
  recordSensorReadSkip,
  startDurationTimer,
} from "../../telemetry/Metrics";
import { detachFromTrace } from "../../telemetry/Spans";

/** Fields that identify a sensor in structured logs. */
export function sensorLogFields(
  sensor: Pick<SDBSensor, "id" | "model" | "address" | "subcontrollerId">,
): Record<string, string | number> {
  return {
    "sproot.sensor.id": sensor.id,
    "sproot.sensor.model": sensor.model,
    ...(sensor.address != null ? { "sproot.sensor.address": sensor.address } : {}),
    ...(sensor.subcontrollerId != null
      ? { "sproot.subcontroller.id": sensor.subcontrollerId }
      : {}),
  };
}

export abstract class SensorBase implements ISensorBase, AsyncDisposable {
  readonly id: number;
  readonly model: keyof typeof Models;
  readonly subcontrollerId: number | null = null;
  readonly address: string | null;
  name: string;
  lastReading: Record<ReadingType, string | undefined>;
  lastReadingTime: Date | null;
  color: string;
  readonly pin: string | null = null;
  deviceZoneId: number | null = null;
  lowCalibrationPoint: number | null = null;
  highCalibrationPoint: number | null = null;
  readonly units: Record<ReadingType, string>;
  readonly sensorsRepository: ISensorsRepository;
  readonly logger: winston.Logger;
  #updateInterval: NodeJS.Timeout | null = null;
  #cache: SensorCache;
  #initialCacheLookback: number;
  #cacheBucketMinutes: number;
  #isTakingReading = false;
  #isDisposed = false;
  #lastStoredReadingTime: Date | null = null;

  constructor(
    sdbSensor: SDBSensor,
    sensorsRepository: ISensorsRepository,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    readingTypes: ReadingType[],
    logger: winston.Logger,
  ) {
    this.id = sdbSensor.id;
    this.name = sdbSensor.name;
    this.subcontrollerId = sdbSensor.subcontrollerId;
    this.model = sdbSensor.model;
    this.address = sdbSensor.address;
    this.color = sdbSensor.color;
    this.pin = sdbSensor.pin;
    this.deviceZoneId = sdbSensor.deviceZoneId;
    this.lowCalibrationPoint = sdbSensor.lowCalibrationPoint;
    this.highCalibrationPoint = sdbSensor.highCalibrationPoint;
    this.lastReading = {} as Record<ReadingType, string>;
    this.lastReadingTime = null;
    this.sensorsRepository = sensorsRepository;
    this.logger = logger;
    this.units = {} as Record<ReadingType, string>;
    this.#initialCacheLookback = initialCacheLookback;
    this.#cacheBucketMinutes = cacheBucketMinutes;
    for (const readingType of readingTypes) {
      this.units[readingType as ReadingType] = Units[readingType as ReadingType];
    }

    this.#cache = new SensorCache(maxCacheSize, sensorsRepository, logger);
  }

  abstract takeReadingAsync(): Promise<void>;

  protected async initializeAsync(maxSensorReadTime: number): Promise<this | null> {
    const profiler = this.logger.startTimer();
    try {
      await this.initializeCacheAsync();
      this.#updateInterval = detachFromTrace(() =>
        setInterval(async () => {
          if (this.#isTakingReading) {
            recordSensorReadSkip(this);
            return null;
          }
          this.#isTakingReading = true;
          const previousReadingTime = this.lastReadingTime;
          const elapsedSeconds = startDurationTimer();
          let outcome: Outcome = "failure";
          try {
            await this.takeReadingAsync();
            // Sensors log their own read failures, and set lastReadingTime only after a good read.
            if (this.lastReadingTime !== previousReadingTime) {
              outcome = "success";
            }
          } catch (err) {
            this.logger.error("Error taking reading for sensor", { ...this.logFields, err });
          } finally {
            recordSensorRead(this, elapsedSeconds(), outcome);
            this.#isTakingReading = false;
          }
        }, maxSensorReadTime),
      );
    } catch (err) {
      this.logger.error("Failed to create sensor", {
        ...this.logFields,
        err,
      });
      return null;
    } finally {
      profiler.done({
        message: `Initialization time for sensor {${this.model}, id: ${this.id}, address: ${this.address}`,
        level: "debug",
      });
    }
    return this;
  }

  /** A reading that finishes after disposal must not change what is saved for the sensor. */
  protected get isDisposed(): boolean {
    return this.#isDisposed;
  }

  get logFields(): Record<string, string | number> {
    return sensorLogFields(this);
  }

  updateName(name: string): void {
    this.name = name;
  }

  updateColor(color: string): void {
    this.color = color;
  }

  getCachedReadings(offset?: number, limit?: number): Partial<Record<ReadingType, SDBReading[]>> {
    const result: Partial<Record<ReadingType, SDBReading[]>> = {};
    for (const key in this.units) {
      result[key as ReadingType] = this.#cache.get(key as ReadingType, offset, limit);
    }
    return result;
  }

  /**
   * Stores the last reading in the cache and the database, unless it was already stored or there is
   * none. Throws if the database write fails.
   */
  async updateDataStoresAsync(): Promise<void> {
    const readingTime = this.lastReadingTime;
    if (readingTime === null || readingTime.getTime() === this.#lastStoredReadingTime?.getTime()) {
      return;
    }
    this.#lastStoredReadingTime = readingTime;
    this.#updateCachedReadings();
    await this.#addLastReadingToDatabaseAsync();
  }

  protected async initializeCacheAsync(): Promise<void> {
    await this.#loadCacheFromDatabaseAsync();
  }

  async #loadCacheFromDatabaseAsync(): Promise<void> {
    try {
      this.#cache.clear();
      await this.#cache.loadFromDatabaseAsync(
        this.id,
        this.#initialCacheLookback,
        this.#cacheBucketMinutes,
      );

      let updateInfoString = "";
      for (const readingType in this.units) {
        updateInfoString += `${readingType}: ${this.#cache.get(readingType as ReadingType).length}`;
        if (readingType != Object.keys(this.units)[Object.keys(this.units).length - 1]) {
          updateInfoString += ", ";
        }
      }
      this.logger.info(
        `Loaded cached readings for {${this.constructor.name}, id: ${this.id}}. Cache Size - ${updateInfoString}`,
      );
    } catch (err) {
      this.logger.error("Failed to load cached readings", { ...this.logFields, err });
    }
  }

  #updateCachedReadings(): void {
    for (const readingType in this.units) {
      const data = this.lastReading[readingType as ReadingType];
      if (data === undefined) {
        continue;
      }
      this.#cache.addData({
        metric: readingType as ReadingType,
        data,
        units: this.units[readingType as ReadingType],
        logTime: this.lastReadingTime?.toISOString(),
      } as SDBReading);
    }

    let updateInfoString = "";
    for (const readingType in this.units) {
      updateInfoString += `${readingType}: ${this.#cache.get(readingType as ReadingType).length}`;
      if (readingType != Object.keys(this.units)[Object.keys(this.units).length - 1]) {
        updateInfoString += ", ";
      }
    }
    this.logger.info(
      `Updated cached readings for {${this.model}, id: ${this.id}}. Cache Size - ${updateInfoString}`,
    );
  }

  #addLastReadingToDatabaseAsync = async (): Promise<void> => {
    try {
      await this.sensorsRepository.addSensorReadingAsync(this);
    } catch (error) {
      this.logger.error("Error adding reading to database for sensor", {
        ...this.logFields,
        err: error,
      });
      throw error;
    }
  };

  [Symbol.asyncDispose](): Promise<void> {
    this.#isDisposed = true;
    if (this.#updateInterval) {
      clearInterval(this.#updateInterval);
    }
    return Promise.resolve();
  }
}
