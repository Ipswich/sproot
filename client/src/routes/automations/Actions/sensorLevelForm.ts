import {
  evaluateSensorCurve,
  MISSING_READING_SECONDS,
  parseOutputCurve,
  type CurveTransition,
  type SensorCurve,
} from "@sproot/common/automation/OutputCurve";
import {
  applyOutputRange,
  type OutputRange,
} from "@sproot/common/automation/OutputRange";
import type { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { ReadingType, Units } from "@sproot/common/sensors/ReadingType";
import {
  convertCelsiusToFahrenheit,
  convertFahrenheitToCelsius,
} from "@sproot/common/utility/DisplayFormats";
import { usesFahrenheit } from "../Conditions/conditionOptions";

export interface SensorPointValues {
  /** Tells the rows of the form apart. */
  key: number;
  /** In the units the user sees. A string while it is not a number yet. */
  reading: number | string;
  level: number | "";
  transition: CurveTransition;
}

/** A curve that follows a sensor. The sensor is null until one is picked. */
export interface SensorValues {
  sensorId: number | null;
  readingType: ReadingType;
  points: SensorPointValues[];
  fallbackLevel: number | "";
}

export interface SensorPreviewPoint extends Record<string, number> {
  /** In the units the user sees. */
  reading: number;
  /** The curve before its range. */
  curve: number;
  output: number;
}

const DEFAULT_READINGS: Record<ReadingType, [low: number, high: number]> = {
  [ReadingType.temperature]: [24, 30],
  [ReadingType.humidity]: [60, 80],
  [ReadingType.pressure]: [1000, 1020],
  [ReadingType.moisture]: [30, 60],
  [ReadingType.voltage]: [0, 3],
};
const DEFAULT_FAHRENHEIT_READINGS: [low: number, high: number] = [75, 85];

const PREVIEW_STEPS = 100;
const PREVIEW_MARGIN = 0.1;

let nextKey = 0;

const toNumber = (reading: number | string): number | null =>
  String(reading).trim() !== "" && Number.isFinite(Number(reading))
    ? Number(reading)
    : null;

const isInFahrenheit = (readingType: ReadingType) =>
  readingType === ReadingType.temperature && usesFahrenheit();

/** A reading of a sensor in the units the user sees. */
export function toShownReading(
  reading: number,
  readingType: ReadingType,
): number {
  return isInFahrenheit(readingType)
    ? convertCelsiusToFahrenheit(reading)!
    : reading;
}

function toSensorReading(reading: number, readingType: ReadingType): number {
  return isInFahrenheit(readingType)
    ? convertFahrenheitToCelsius(reading)!
    : reading;
}

export function readingUnit(readingType: ReadingType): string {
  return isInFahrenheit(readingType) ? "°F" : Units[readingType];
}

/** Takes a reading in the units the user sees. */
export function describeReading(
  shownReading: number,
  readingType: ReadingType,
): string {
  return `${Number(shownReading.toFixed(1))}${readingUnit(readingType)}`;
}

export function readingTypesOf(sensor: ISensorBase | undefined): ReadingType[] {
  return Object.keys(sensor?.units ?? {}) as ReadingType[];
}

/** Points from 0% at a usual low reading to 100% at a high one. */
export function defaultSensorPoints(
  readingType: ReadingType,
): SensorPointValues[] {
  const [low, high] = isInFahrenheit(readingType)
    ? DEFAULT_FAHRENHEIT_READINGS
    : DEFAULT_READINGS[readingType];
  return [
    { key: nextKey++, reading: low, level: 0, transition: "linear" },
    { key: nextKey++, reading: high, level: 100, transition: "linear" },
  ];
}

export function defaultSensor(sensor: ISensorBase | undefined): SensorValues {
  const readingType = readingTypesOf(sensor)[0] ?? ReadingType.temperature;
  return {
    sensorId: sensor == null ? null : Number(sensor.id),
    readingType,
    points: defaultSensorPoints(readingType),
    fallbackLevel: 0,
  };
}

/** Picks a sensor, and new points when it does not measure what the old ones are about. */
export function withSensor(
  values: SensorValues,
  sensor: ISensorBase,
): SensorValues {
  const readingTypes = readingTypesOf(sensor);
  const sensorId = Number(sensor.id);
  return readingTypes.includes(values.readingType) || readingTypes.length === 0
    ? { ...values, sensorId }
    : withReadingType({ ...values, sensorId }, readingTypes[0]!);
}

export function withReadingType(
  values: SensorValues,
  readingType: ReadingType,
): SensorValues {
  return readingType === values.readingType
    ? values
    : { ...values, readingType, points: defaultSensorPoints(readingType) };
}

/** A straight line between the lowest and highest reading of the points, going up or down. */
export function straightPoints(
  points: SensorPointValues[],
  readingType: ReadingType,
  direction: "up" | "down",
): SensorPointValues[] {
  const readings = points.flatMap(({ reading }) => toNumber(reading) ?? []);
  const peak = Math.max(...points.map(({ level }) => level || 0)) || 100;
  const [low, high] = defaultSensorPoints(readingType);
  const hasSpan = new Set(readings).size > 1;
  return [
    {
      ...low!,
      reading: hasSpan ? Math.min(...readings) : low!.reading,
      level: direction === "up" ? 0 : peak,
    },
    {
      ...high!,
      reading: hasSpan ? Math.max(...readings) : high!.reading,
      level: direction === "up" ? peak : 0,
    },
  ];
}

export function toSensorValues({
  sensorId,
  readingType,
  points,
  fallbackLevel,
}: SensorCurve): SensorValues {
  return {
    sensorId,
    readingType,
    points: points.map(({ reading, level, transition }) => ({
      key: nextKey++,
      reading: toShownReading(reading, readingType),
      level,
      transition,
    })),
    fallbackLevel,
  };
}

/** The curve to send, or null while it has errors. */
export function toSensorCurve({
  sensorId,
  readingType,
  points,
  fallbackLevel,
}: SensorValues): SensorCurve | null {
  const { curve } = parseOutputCurve({
    input: "sensor",
    sensorId,
    readingType,
    points: points.map(({ reading, level, transition }) => {
      const entered = toNumber(reading);
      return {
        reading: entered == null ? null : toSensorReading(entered, readingType),
        level,
        transition,
      };
    }),
    fallbackLevel,
  });
  return curve?.input === "sensor" ? curve : null;
}

/** What is wrong with each field of the points, in the order of the points. */
export function sensorPointErrors(
  points: SensorPointValues[],
): { reading: string | null; level: string | null }[] {
  return points.map(({ reading, level }, index) => ({
    reading:
      toNumber(reading) == null
        ? "Enter a reading"
        : points.findIndex(
              (other) => toNumber(other.reading) === toNumber(reading),
            ) !== index
          ? "Already used"
          : null,
    level: level === "" ? "Enter a level" : null,
  }));
}

/** Adds a point on the curve, in the middle of the widest gap, and puts the points in order. */
export function addSensorPoint(values: SensorValues): SensorValues {
  const { points, readingType } = values;
  const curve = toSensorCurve({ ...values, sensorId: 1, fallbackLevel: 0 });
  if (curve == null) {
    return values;
  }
  const sorted = [...points].sort(
    (left, right) => Number(left.reading) - Number(right.reading),
  );
  const gapAfter = (index: number) =>
    Number(sorted[index + 1]!.reading) - Number(sorted[index]!.reading);
  const widest = sorted
    .slice(0, -1)
    .reduce(
      (best, _point, index) =>
        gapAfter(index) > gapAfter(best) ? index : best,
      0,
    );
  const before = sorted[widest]!;
  const reading = Number(
    (Number(before.reading) + gapAfter(widest) / 2).toFixed(3),
  );
  sorted.splice(widest + 1, 0, {
    key: nextKey++,
    reading,
    level: evaluateSensorCurve(curve, toSensorReading(reading, readingType)),
    transition: before.transition,
  });
  return { ...values, points: sorted };
}

/** The sensor's reading in its own units, or null when it has none recent enough for a curve to use. */
export function recentReading(
  sensor: ISensorBase | undefined,
  readingType: ReadingType,
  now = new Date(),
): number | null {
  const reading = parseFloat(sensor?.lastReading[readingType] ?? "");
  const readAt = sensor?.lastReadingTime;
  return Number.isFinite(reading) &&
    readAt != null &&
    now.getTime() - new Date(readAt).getTime() <= MISSING_READING_SECONDS * 1000
    ? reading
    : null;
}

export function sensorLevel(
  curve: SensorCurve,
  reading: number,
  range: OutputRange | null | undefined,
): number {
  return applyOutputRange(evaluateSensorCurve(curve, reading), range ?? null);
}

/** The level at readings from just below the first point to just above the last one. */
export function previewSensorCurve(
  curve: SensorCurve,
  { isPwm, range }: { isPwm: boolean; range?: OutputRange | null | undefined },
): SensorPreviewPoint[] {
  const readings = curve.points.map(({ reading }) => reading);
  const first = Math.min(...readings);
  const span = Math.max(...readings) - first;
  const start = first - span * PREVIEW_MARGIN;
  const length = span * (1 + 2 * PREVIEW_MARGIN);
  const shown = [
    ...Array.from(
      { length: PREVIEW_STEPS + 1 },
      (_, index) => start + (length * index) / PREVIEW_STEPS,
    ),
    ...readings.flatMap((reading) => [reading - span / 10_000, reading]),
  ].sort((left, right) => left - right);
  return shown.map((reading) => {
    const level = sensorLevel(curve, reading, range);
    return {
      reading: toShownReading(reading, curve.readingType),
      curve: evaluateSensorCurve(curve, reading),
      output: isPwm ? level : level > 0 ? 100 : 0,
    };
  });
}
