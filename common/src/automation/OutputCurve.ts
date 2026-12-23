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

type OutputCurve = TimeOfDayCurve;

/** The curve's level at `now`, in whole percent. `eventTimes` are those of the same local day. */
function evaluateOutputCurve(curve: OutputCurve, now: Date, eventTimes?: EventTimes): number {
  return evaluateOutputCurveAt(curve, toSecondsOfDay(now), eventTimes);
}

/**
 * The curve's level at a number of seconds after local midnight, in whole percent. Points whose event
 * does not happen that day are left out, and the level is 0 when that leaves too few points.
 */
function evaluateOutputCurveAt(
  curve: OutputCurve,
  secondsOfDay: number,
  eventTimes?: EventTimes,
): number {
  const points = curve.points
    .flatMap((point) => {
      const seconds = pointSecondsOfDay(point, eventTimes);
      return seconds == null ? [] : [{ ...point, seconds }];
    })
    .sort((left, right) => left.seconds - right.seconds);
  if (points.length < MIN_CURVE_POINTS) {
    return 0;
  }

  const passedPoints = points.filter((point) => point.seconds <= secondsOfDay).length;
  const from = points[(passedPoints - 1 + points.length) % points.length]!;
  const to = points[passedPoints % points.length]!;

  const duration = secondsForward(from.seconds, to.seconds);
  const progress = duration === 0 ? 0 : secondsForward(from.seconds, secondsOfDay) / duration;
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
  return curve.points.map(({ time }) => time).filter(isDynamicTimePoint);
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
  if (value["input"] !== "timeOfDay") {
    errors.push("Curve input must be: timeOfDay.");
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

  const points: TimeOfDayPoint[] = [];
  const times = new Set<string>();
  rawPoints.forEach((rawPoint: unknown, index) => {
    const name = `Curve point ${index + 1}`;
    if (!isRecord(rawPoint)) {
      errors.push(`${name} must be an object.`);
      return;
    }
    const { time, level, transition } = rawPoint;
    const offsetSeconds = rawPoint["offsetSeconds"] ?? 0;
    const isEvent = typeof time === "string" && isDynamicTimePoint(time);
    const key = `${time} ${offsetSeconds}`;
    if (!isEvent && (typeof time !== "string" || !CLOCK_TIME.test(time))) {
      errors.push(`${name}: time must be HH:MM or a supported solar/lunar point.`);
    } else if (times.has(key)) {
      errors.push(`${name}: another point is already at ${time}.`);
    } else {
      times.add(key);
    }
    if (
      typeof offsetSeconds !== "number" ||
      !Number.isInteger(offsetSeconds) ||
      Math.abs(offsetSeconds) > MAX_OFFSET_SECONDS
    ) {
      errors.push(
        `${name}: offsetSeconds must be a whole number from -${MAX_OFFSET_SECONDS} to ${MAX_OFFSET_SECONDS}.`,
      );
    } else if (offsetSeconds !== 0 && !isEvent) {
      errors.push(`${name}: an offset is only supported for solar/lunar points.`);
    }
    if (typeof level !== "number" || !Number.isInteger(level) || level < 0 || level > 100) {
      errors.push(`${name}: level must be a whole number from 0 to 100.`);
    }
    if (!isCurveTransition(transition)) {
      errors.push(`${name}: transition must be one of: ${CURVE_TRANSITIONS.join(", ")}.`);
    }
    points.push({
      time,
      ...(offsetSeconds !== 0 ? { offsetSeconds } : {}),
      level,
      transition,
    } as TimeOfDayPoint);
  });

  if (errors.length > 0) {
    return { curve: null, errors };
  }
  const curve: OutputCurve = { input: "timeOfDay", points };
  if (curveEvents(curve).length === 0) {
    points.sort((left, right) => left.time.localeCompare(right.time));
  }
  return { curve, errors: [] };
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

/** Seconds from one time of day to the next occurrence of another. */
function secondsForward(from: number, to: number): number {
  return (((to - from) % SECONDS_PER_DAY) + SECONDS_PER_DAY) % SECONDS_PER_DAY;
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
  MAX_OFFSET_SECONDS,
  MIN_CURVE_POINTS,
  curveEvents,
  evaluateOutputCurve,
  evaluateOutputCurveAt,
  parseOutputCurve,
  pointSecondsOfDay,
};
export type { CurveTransition, OutputCurve, TimeOfDayCurve, TimeOfDayPoint };
