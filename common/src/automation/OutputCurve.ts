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

type OutputCurve = TimeOfDayCurve | CycleCurve;

/** The curve's level at `now`, in whole percent. `eventTimes` are those of the same local day. */
function evaluateOutputCurve(curve: OutputCurve, now: Date, eventTimes?: EventTimes): number {
  return evaluateOutputCurveAt(
    curve,
    curve.input === "cycle" ? secondsOfCycle(curve, now) : toSecondsOfDay(now),
    eventTimes,
  );
}

/**
 * The curve's level at a number of seconds after local midnight, or after the start of its cycle, in
 * whole percent. Points whose event does not happen that day are left out, and the level is 0 when that
 * leaves too few points.
 */
function evaluateOutputCurveAt(
  curve: OutputCurve,
  seconds: number,
  eventTimes?: EventTimes,
): number {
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

/** The solar and lunar events that a curve's points are at. */
function curveEvents(curve: OutputCurve): DynamicTimePoint[] {
  return curve.input === "timeOfDay"
    ? curve.points.map(({ time }) => time).filter(isDynamicTimePoint)
    : [];
}

/**
 * Checks an untrusted curve. Returns it, or what is wrong with it. Its points are put in time order
 * unless some are at events, since their order can differ from day to day.
 */
function parseOutputCurve(
  value: unknown,
): { curve: OutputCurve; errors: [] } | { curve: null; errors: string[] } {
  if (!isRecord(value)) {
    return { curve: null, errors: ["Curve must be an object."] };
  }

  const errors: string[] = [];
  const { input, everySeconds } = value;
  const isCycle = input === "cycle";
  if (!isCycle && input !== "timeOfDay") {
    errors.push("Curve input must be one of: timeOfDay, cycle.");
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
  const curve: TimeOfDayCurve = { input: "timeOfDay", points: points as TimeOfDayPoint[] };
  if (curveEvents(curve).length === 0) {
    curve.points.sort((left, right) => left.time.localeCompare(right.time));
  }
  return { curve, errors: [] };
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
  curveEvents,
  evaluateOutputCurve,
  evaluateOutputCurveAt,
  parseOutputCurve,
  pointSecondsOfDay,
  secondsOfCycle,
};
export type {
  CurveTransition,
  CycleCurve,
  CyclePoint,
  OutputCurve,
  TimeOfDayCurve,
  TimeOfDayPoint,
};
