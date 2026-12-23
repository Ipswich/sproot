import { ReadingType } from "../sensors/ReadingType";
import {
  dayOfYearOf,
  FULL_SUN_VALUES,
  type FullSun,
  parseMonthAndDay,
  sunStrength,
} from "./SunStrength";
import {
  type DynamicTimePoint,
  type EventTimes,
  isDynamicTimePoint,
  toSecondsOfDay,
} from "./TimeConditionTimePoints";

const CURVE_TRANSITIONS = ["step", "linear", "smooth", "easeOut", "easeIn"] as const;
const MIN_CURVE_POINTS = 2;
const MAX_CURVE_POINTS = 24;

const CLOCK_TIME = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;
const SECONDS_PER_DAY = 24 * 60 * 60;
const MAX_OFFSET_SECONDS = SECONDS_PER_DAY / 2;
const MIN_CYCLE_SECONDS = 10;
const MAX_CYCLE_SECONDS = SECONDS_PER_DAY;
/** How long a sensor curve uses the last reading when no newer one arrives. */
const MISSING_READING_SECONDS = 5 * 60;

/**
 * How a curve gets from a point to the next one. `step` holds the level until the next point, `smooth`
 * is flat at both ends, `easeOut` flattens towards the next point and `easeIn` starts flat.
 */
type CurveTransition = (typeof CURVE_TRANSITIONS)[number];

interface TimeOfDayPoint {
  /** Local clock time as HH:MM, or a solar or lunar event. */
  time: string;
  /** How long after an event the point is, or before it when negative. */
  offsetSeconds?: number;
  /** Whole percent, from 0 to 100. */
  level: number;
  transition: CurveTransition;
}

/** A level that follows the local time of day. The last point leads to the first one of the next day. */
interface TimeOfDayCurve {
  input: "timeOfDay";
  points: TimeOfDayPoint[];
}

interface CyclePoint {
  /** How long after the start of the cycle the point is. */
  atSeconds: number;
  /** Whole percent, from 0 to 100. */
  level: number;
  transition: CurveTransition;
}

/** A level that repeats every `everySeconds`. The last point leads to the first one of the next cycle. */
interface CycleCurve {
  input: "cycle";
  everySeconds: number;
  points: CyclePoint[];
}

/** A level that follows the strength of the sun at a latitude, from 0 while it is down to 100. */
interface SunCurve {
  input: "sun";
  /** In degrees, negative in the south. */
  latitude: number;
  /** The date to stay at as MM-DD, or null to follow the calendar. */
  date: string | null;
  /** The local clock time as HH:MM at which the sun is highest, or null for the real solar noon. */
  noon: string | null;
  /** The sun that counts as 100. */
  fullSun: FullSun;
}

interface SensorPoint {
  /** The reading at which the curve is at `level`, in the sensor's own units. */
  reading: number;
  /** Whole percent, from 0 to 100. */
  level: number;
  transition: CurveTransition;
}

/** A level that follows a sensor. It stays at the level of the first point below it, and of the last above it. */
interface SensorCurve {
  input: "sensor";
  sensorId: number;
  readingType: ReadingType;
  points: SensorPoint[];
  /** The level while the sensor has no recent reading. */
  fallbackLevel: number;
}

/** A curve that depends on nothing but the time. */
type TimedCurve = TimeOfDayCurve | CycleCurve | SunCurve;
type OutputCurve = TimedCurve | SensorCurve;

/** The curve's level at `now`, in whole percent. `eventTimes` are those of the same local day. */
function evaluateOutputCurve(curve: TimedCurve, now: Date, eventTimes?: EventTimes): number {
  return evaluateOutputCurveAt(
    curve,
    curve.input === "cycle" ? secondsOfCycle(curve, now) : toSecondsOfDay(now),
    eventTimes,
    now,
  );
}

/**
 * The curve's level at a number of seconds after local midnight, or after the start of its cycle, in
 * whole percent. Points whose event does not happen that day are left out, and the level is 0 when that
 * leaves too few points. `day` is any moment of the day, for a curve that follows the sun.
 */
function evaluateOutputCurveAt(
  curve: TimedCurve,
  seconds: number,
  eventTimes?: EventTimes,
  day = new Date(),
): number {
  if (curve.input === "sun") {
    return sunLevelAt(curve, seconds, eventTimes, day);
  }
  if (curve.input === "cycle") {
    return levelBetween(
      curve.points.map((point) => ({ ...point, seconds: point.atSeconds })),
      seconds,
      curve.everySeconds,
    );
  }
  return levelBetween(
    curve.points.flatMap((point) => {
      const pointSeconds = pointSecondsOfDay(point, eventTimes);
      return pointSeconds == null ? [] : [{ ...point, seconds: pointSeconds }];
    }),
    seconds,
    SECONDS_PER_DAY,
  );
}

/** The level of a sensor curve at a reading, in whole percent. */
function evaluateSensorCurve({ points }: Pick<SensorCurve, "points">, reading: number): number {
  const sorted = [...points].sort((left, right) => left.reading - right.reading);
  const next = sorted.findIndex((point) => point.reading > reading);
  if (next <= 0) {
    return sorted.at(next)!.level;
  }
  const from = sorted[next - 1]!;
  const to = sorted[next]!;
  const progress = (reading - from.reading) / (to.reading - from.reading);
  return Math.round(from.level + (to.level - from.level) * ease(from.transition, progress));
}

/** The level of a sun curve, which is 0 when the real solar noon is needed but not known. */
function sunLevelAt(
  { latitude, date, noon, fullSun }: SunCurve,
  secondsOfDay: number,
  eventTimes: EventTimes | undefined,
  day: Date,
): number {
  const noonSeconds = noon == null ? eventTimes?.solarNoon : clockSecondsOfDay(noon);
  if (noonSeconds == null) {
    return 0;
  }
  const dayOfYear = date == null ? null : parseMonthAndDay(date);
  return Math.round(
    100 *
      sunStrength({
        latitude,
        dayOfYear: dayOfYear ?? dayOfYearOf(day),
        secondsFromNoon: secondsOfDay - noonSeconds,
        fullSun,
      }),
  );
}

/**
 * How far into its cycle a curve is. Cycles are counted from a fixed local midnight, so one is never cut
 * short, and a length that divides a day starts a cycle at every midnight.
 */
function secondsOfCycle({ everySeconds }: Pick<CycleCurve, "everySeconds">, now: Date): number {
  const days = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 1000;
  return (days + toSecondsOfDay(now)) % everySeconds;
}

/** The level at `seconds` into a period of `length` seconds that repeats. */
function levelBetween(
  placedPoints: { seconds: number; level: number; transition: CurveTransition }[],
  seconds: number,
  length: number,
): number {
  const points = [...placedPoints].sort((left, right) => left.seconds - right.seconds);
  if (points.length < MIN_CURVE_POINTS) {
    return 0;
  }

  const passedPoints = points.filter((point) => point.seconds <= seconds).length;
  const from = points[(passedPoints - 1 + points.length) % points.length]!;
  const to = points[passedPoints % points.length]!;

  const duration = secondsForward(from.seconds, to.seconds, length);
  const progress = duration === 0 ? 0 : secondsForward(from.seconds, seconds, length) / duration;
  return Math.round(from.level + (to.level - from.level) * ease(from.transition, progress));
}

/** Seconds after local midnight at which a point falls, or null when its event does not happen that day. */
function pointSecondsOfDay(
  { time, offsetSeconds = 0 }: Pick<TimeOfDayPoint, "time" | "offsetSeconds">,
  eventTimes: EventTimes = {},
): number | null {
  if (!isDynamicTimePoint(time)) {
    return clockSecondsOfDay(time);
  }
  const eventSeconds = eventTimes[time];
  return eventSeconds == null ? null : secondsForward(0, eventSeconds + offsetSeconds);
}

/** The solar and lunar events that a curve depends on. */
function curveEvents(curve: OutputCurve): DynamicTimePoint[] {
  switch (curve.input) {
    case "timeOfDay":
      return curve.points.map(({ time }) => time).filter(isDynamicTimePoint);
    case "sun":
      return curve.noon == null ? ["solarNoon"] : [];
    case "cycle":
    case "sensor":
      return [];
  }
}

/**
 * Checks an untrusted curve. Returns it, or what is wrong with it. Its points are put in order
 * unless some are at events, since their order can differ from day to day.
 */
function parseOutputCurve(
  value: unknown,
): { curve: OutputCurve; errors: [] } | { curve: null; errors: string[] } {
  if (!isRecord(value)) {
    return { curve: null, errors: ["Curve must be an object."] };
  }

  if (value["input"] === "sun") {
    return parseSunCurve(value);
  }

  const errors: string[] = [];
  const { input, everySeconds } = value;
  const isCycle = input === "cycle";
  const isSensor = input === "sensor";
  if (!isCycle && !isSensor && input !== "timeOfDay") {
    errors.push("Curve input must be one of: timeOfDay, cycle, sun, sensor.");
  }
  if (isSensor) {
    errors.push(...sensorFieldErrors(value));
  }
  const isLengthValid =
    isCycle && isWholeNumber(everySeconds, MIN_CYCLE_SECONDS, MAX_CYCLE_SECONDS);
  if (isCycle && !isLengthValid) {
    errors.push(
      `Curve everySeconds must be a whole number from ${MIN_CYCLE_SECONDS} to ${MAX_CYCLE_SECONDS}.`,
    );
  }

  const rawPoints = value["points"];
  if (
    !Array.isArray(rawPoints) ||
    rawPoints.length < MIN_CURVE_POINTS ||
    rawPoints.length > MAX_CURVE_POINTS
  ) {
    errors.push(`Curve must have ${MIN_CURVE_POINTS} to ${MAX_CURVE_POINTS} points.`);
    return { curve: null, errors };
  }

  const usedPlaces = new Set<string>();
  const cycleSeconds = isLengthValid ? everySeconds : MAX_CYCLE_SECONDS;
  const points = rawPoints.map((rawPoint: unknown, index) => {
    const name = `Curve point ${index + 1}`;
    if (!isRecord(rawPoint)) {
      errors.push(`${name} must be an object.`);
      return null;
    }
    const place = isCycle
      ? parseCyclePlace(rawPoint, name, cycleSeconds, usedPlaces, errors)
      : isSensor
        ? parseReadingPlace(rawPoint, name, usedPlaces, errors)
        : parseDayPlace(rawPoint, name, usedPlaces, errors);
    const { level, transition } = rawPoint;
    if (!isWholeNumber(level, 0, 100)) {
      errors.push(`${name}: level must be a whole number from 0 to 100.`);
    }
    if (!isCurveTransition(transition)) {
      errors.push(`${name}: transition must be one of: ${CURVE_TRANSITIONS.join(", ")}.`);
    }
    return { ...place, level, transition };
  });

  if (errors.length > 0) {
    return { curve: null, errors };
  }
  if (isCycle) {
    const cyclePoints = points as CyclePoint[];
    cyclePoints.sort((left, right) => left.atSeconds - right.atSeconds);
    return { curve: { input, everySeconds: cycleSeconds, points: cyclePoints }, errors: [] };
  }
  if (isSensor) {
    const { sensorId, readingType, fallbackLevel } = value as unknown as SensorCurve;
    const sensorPoints = points as SensorPoint[];
    sensorPoints.sort((left, right) => left.reading - right.reading);
    return {
      curve: { input, sensorId, readingType, points: sensorPoints, fallbackLevel },
      errors: [],
    };
  }
  const curve: TimeOfDayCurve = { input: "timeOfDay", points: points as TimeOfDayPoint[] };
  if (curveEvents(curve).length === 0) {
    curve.points.sort((left, right) => left.time.localeCompare(right.time));
  }
  return { curve, errors: [] };
}

function parseSunCurve(
  value: Record<string, unknown>,
): { curve: SunCurve; errors: [] } | { curve: null; errors: string[] } {
  const { latitude, date = null, noon = null, fullSun } = value;
  const errors: string[] = [];
  if (!(typeof latitude === "number" && latitude >= -90 && latitude <= 90)) {
    errors.push("Curve latitude must be a number from -90 to 90.");
  }
  if (date !== null && (typeof date !== "string" || parseMonthAndDay(date) == null)) {
    errors.push("Curve date must be MM-DD, or null to follow the calendar.");
  }
  if (noon !== null && (typeof noon !== "string" || !CLOCK_TIME.test(noon))) {
    errors.push("Curve noon must be HH:MM, or null for the real solar noon.");
  }
  if (!FULL_SUN_VALUES.includes(fullSun as FullSun)) {
    errors.push(`Curve fullSun must be one of: ${FULL_SUN_VALUES.join(", ")}.`);
  }
  return errors.length > 0
    ? { curve: null, errors }
    : { curve: { input: "sun", latitude, date, noon, fullSun } as SunCurve, errors: [] };
}

function sensorFieldErrors({
  sensorId,
  readingType,
  fallbackLevel,
}: Record<string, unknown>): string[] {
  const readingTypes = Object.values(ReadingType);
  return [
    isWholeNumber(sensorId, 1, Number.MAX_SAFE_INTEGER)
      ? null
      : "Curve sensorId must be the id of a sensor.",
    readingTypes.includes(readingType as ReadingType)
      ? null
      : `Curve readingType must be one of: ${readingTypes.join(", ")}.`,
    isWholeNumber(fallbackLevel, 0, 100)
      ? null
      : "Curve fallbackLevel must be a whole number from 0 to 100.",
  ].filter((error) => error != null);
}

/** Reads the reading a point is at, and adds what is wrong with it to `errors`. */
function parseReadingPlace(
  { reading }: Record<string, unknown>,
  name: string,
  usedPlaces: Set<string>,
  errors: string[],
): Record<string, unknown> {
  if (typeof reading !== "number" || !Number.isFinite(reading)) {
    errors.push(`${name}: reading must be a number.`);
  } else if (usedPlaces.has(String(reading))) {
    errors.push(`${name}: another point is already at ${reading}.`);
  } else {
    usedPlaces.add(String(reading));
  }
  return { reading };
}

/** Reads when a point of a cycle is, and adds what is wrong with it to `errors`. */
function parseCyclePlace(
  { atSeconds }: Record<string, unknown>,
  name: string,
  cycleSeconds: number,
  usedPlaces: Set<string>,
  errors: string[],
): Record<string, unknown> {
  if (!isWholeNumber(atSeconds, 0, cycleSeconds - 1)) {
    errors.push(`${name}: atSeconds must be a whole number from 0 to ${cycleSeconds - 1}.`);
  } else if (usedPlaces.has(String(atSeconds))) {
    errors.push(`${name}: another point is already at ${atSeconds} seconds.`);
  } else {
    usedPlaces.add(String(atSeconds));
  }
  return { atSeconds };
}

/** Reads when a point of a day is, and adds what is wrong with it to `errors`. */
function parseDayPlace(
  { time, offsetSeconds: rawOffset }: Record<string, unknown>,
  name: string,
  usedPlaces: Set<string>,
  errors: string[],
): Record<string, unknown> {
  const offsetSeconds = rawOffset ?? 0;
  const isEvent = typeof time === "string" && isDynamicTimePoint(time);
  const key = `${time} ${offsetSeconds}`;
  if (!isEvent && (typeof time !== "string" || !CLOCK_TIME.test(time))) {
    errors.push(`${name}: time must be HH:MM or a supported solar/lunar point.`);
  } else if (usedPlaces.has(key)) {
    errors.push(`${name}: another point is already at ${time}.`);
  } else {
    usedPlaces.add(key);
  }
  if (!isWholeNumber(offsetSeconds, -MAX_OFFSET_SECONDS, MAX_OFFSET_SECONDS)) {
    errors.push(
      `${name}: offsetSeconds must be a whole number from -${MAX_OFFSET_SECONDS} to ${MAX_OFFSET_SECONDS}.`,
    );
  } else if (offsetSeconds !== 0 && !isEvent) {
    errors.push(`${name}: an offset is only supported for solar/lunar points.`);
  }
  return { time, ...(offsetSeconds !== 0 ? { offsetSeconds } : {}) };
}

function isWholeNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isCurveTransition(value: unknown): value is CurveTransition {
  return CURVE_TRANSITIONS.includes(value as CurveTransition);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clockSecondsOfDay(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours! * 3600 + minutes! * 60;
}

/** Seconds from one moment of a repeating period, a day by default, to the next occurrence of another. */
function secondsForward(from: number, to: number, length = SECONDS_PER_DAY): number {
  return (((to - from) % length) + length) % length;
}

function ease(transition: CurveTransition, progress: number): number {
  switch (transition) {
    case "step":
      return 0;
    case "linear":
      return progress;
    case "smooth":
      return (1 - Math.cos(progress * Math.PI)) / 2;
    case "easeOut":
      return Math.sin((progress * Math.PI) / 2);
    case "easeIn":
      return 1 - Math.cos((progress * Math.PI) / 2);
  }
}

export {
  CURVE_TRANSITIONS,
  MAX_CURVE_POINTS,
  MAX_CYCLE_SECONDS,
  MAX_OFFSET_SECONDS,
  MIN_CURVE_POINTS,
  MIN_CYCLE_SECONDS,
  MISSING_READING_SECONDS,
  curveEvents,
  evaluateOutputCurve,
  evaluateOutputCurveAt,
  evaluateSensorCurve,
  parseOutputCurve,
  pointSecondsOfDay,
  secondsOfCycle,
};
export type {
  CurveTransition,
  CycleCurve,
  CyclePoint,
  OutputCurve,
  SensorCurve,
  SensorPoint,
  SunCurve,
  TimedCurve,
  TimeOfDayCurve,
  TimeOfDayPoint,
};
