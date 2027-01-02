import { ISensorsRepository } from "../../database/repositories/sensors/ISensorsRepository";
import { Reading } from "../Reading";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { QueueCache } from "@sproot/common/utility/QueueCache";
import winston from "winston";

export class SensorCache {
  queueCache: Record<ReadingType, QueueCache<Reading>>;
  sensorsRepository: ISensorsRepository;
  logger: winston.Logger;
  readonly maxSize: number;
  constructor(maxSize: number, sensorsRepository: ISensorsRepository, logger: winston.Logger) {
    this.maxSize = maxSize;
    this.queueCache = {} as Record<ReadingType, QueueCache<Reading>>;
    this.sensorsRepository = sensorsRepository;
    this.logger = logger;
  }

  get(key: ReadingType, offset?: number, limit?: number): Reading[] {
    if (!this.queueCache[key]) {
      return [];
    }
    return this.queueCache[key].get(offset, limit);
  }

  async loadFromDatabaseAsync(
    sensorId: number,
    minutes: number,
    bucketMinutes: number = 5,
  ): Promise<void> {
    this.clear();
    const readings = await this.sensorsRepository.getBucketedSensorReadingsAsync(
      { id: sensorId },
      new Date(),
      minutes,
      bucketMinutes,
    );
    const savedReadings =
      readings ??
      (await this.sensorsRepository.getSensorReadingsAsync({ id: sensorId }, new Date(), minutes));
    for (const reading of savedReadings) {
      const newReading: Reading = {
        data: reading.data,
        metric: reading.metric,
        units: reading.units,
        logTime: reading.logTime,
      };

      if (!this.queueCache[reading.metric]) {
        this.queueCache[reading.metric] = new QueueCache<Reading>(this.maxSize);
      }
      this.queueCache[reading.metric].addData(newReading);
    }
  }

  addData(reading: Omit<Reading, "logTime">, now = new Date()): void {
    if (!this.queueCache[reading.metric]) {
      this.queueCache[reading.metric] = new QueueCache<Reading>(this.maxSize);
    }
    this.queueCache[reading.metric].addData({
      data: reading.data,
      metric: reading.metric,
      units: reading.units,
      logTime: now,
    });
  }

  clear(): void {
    for (const key in this.queueCache) {
      this.queueCache[key as ReadingType].clear();
    }
  }
}
