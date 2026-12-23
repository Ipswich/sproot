import { MISSING_READING_SECONDS } from "@sproot/common/automation/OutputCurve";
import type { ReadingType } from "@sproot/common/sensors/ReadingType";
import winston from "winston";
import type { SensorList } from "../sensors/list/SensorList";

export const READING_HOLD_MILLISECONDS = MISSING_READING_SECONDS * 1000;

/** A reading, null when it is missing, or undefined when the sensor may still give its first one. */
export type SensorReading = number | null | undefined;

/** Gives the latest reading of a sensor in the sensor's own units. */
export type SensorReadingLookup = (sensorId: number, readingType: ReadingType) => SensorReading;

type KnownReading = { value: number | undefined; at: number; isReportedMissing: boolean };

/** Reads sensors for output curves, and holds the last good reading for a while when a sensor fails. */
export class SensorReadings {
  #sensorList: SensorList;
  #logger: winston.Logger;
  #known = new Map<string, KnownReading>();

  constructor(sensorList: SensorList, logger: winston.Logger) {
    this.#sensorList = sensorList;
    this.#logger = logger;
  }

  /**
   * A sensor without any reading yet has the hold time to give one, counted from when it is first asked
   * for, so that a restart does not count as a failure.
   */
  read(sensorId: number, readingType: ReadingType, now: Date): SensorReading {
    const key = `${sensorId}:${readingType}`;
    const sensor = this.#sensorList.sensors[sensorId];
    const value = parseFloat(sensor?.lastReading[readingType] ?? "");
    const readAt = sensor?.lastReadingTime?.getTime();

    let known = this.#known.get(key);
    if (Number.isFinite(value) && readAt != null && (known == null || readAt !== known.at)) {
      known = { value, at: readAt, isReportedMissing: false };
      this.#known.set(key, known);
    } else if (known == null) {
      known = { value: undefined, at: readAt ?? now.getTime(), isReportedMissing: false };
      this.#known.set(key, known);
    }

    if (now.getTime() - known.at <= READING_HOLD_MILLISECONDS) {
      return known.value;
    }
    if (!known.isReportedMissing) {
      known.isReportedMissing = true;
      this.#logger.warn("Sensor has no recent reading, so output curves use their fallback level", {
        "sproot.sensor.id": sensorId,
        "sproot.sensor.reading_type": readingType,
      });
    }
    return null;
  }
}
