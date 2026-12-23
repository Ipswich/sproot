const CURVE_TRANSITIONS = ["step", "linear", "smooth", "easeOut", "easeIn"] as const;
const MIN_CURVE_POINTS = 2;
const MAX_CURVE_POINTS = 24;

const CLOCK_TIME = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;
const SECONDS_PER_DAY = 24 * 60 * 60;

/**
 * How a curve gets from a point to the next one. `step` holds the level until the next point, `smooth`
 * is flat at both ends, `easeOut` flattens towards the next point and `easeIn` starts flat.
 */
type CurveTransition = (typeof CURVE_TRANSITIONS)[number];

interface TimeOfDayPoint {
  /** Local clock time, as HH:MM. */
  time: string;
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

/** The curve's level at `now`, in whole percent. */
function evaluateOutputCurve(curve: OutputCurve, now: Date): number {
  return evaluateOutputCurveAt(
    curve,
    now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000,
  );
}

/** The curve's level at a number of seconds after local midnight, in whole percent. */
function evaluateOutputCurveAt(curve: OutputCurve, secondsOfDay: number): number {
  const points = curve.points
    .map((point) => ({ ...point, seconds: toSecondsOfDay(point.time) }))
    .sort((left, right) => left.seconds - right.seconds);

  const passedPoints = points.filter((point) => point.seconds <= secondsOfDay).length;
  const from = points[(passedPoints - 1 + points.length) % points.length]!;
  const to = points[passedPoints % points.length]!;

  const duration = secondsForward(from.seconds, to.seconds);
  const progress = duration === 0 ? 0 : secondsForward(from.seconds, secondsOfDay) / duration;
  return Math.round(from.level + (to.level - from.level) * ease(from.transition, progress));
}

/** Checks an untrusted curve. Returns it with its points in time order, or what is wrong with it. */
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
    if (typeof time !== "string" || !CLOCK_TIME.test(time)) {
      errors.push(`${name}: time must be HH:MM.`);
    } else if (times.has(time)) {
      errors.push(`${name}: another point is already at ${time}.`);
    } else {
      times.add(time);
    }
    if (typeof level !== "number" || !Number.isInteger(level) || level < 0 || level > 100) {
      errors.push(`${name}: level must be a whole number from 0 to 100.`);
    }
    if (!isCurveTransition(transition)) {
      errors.push(`${name}: transition must be one of: ${CURVE_TRANSITIONS.join(", ")}.`);
    }
    points.push({ time, level, transition } as TimeOfDayPoint);
  });

  if (errors.length > 0) {
    return { curve: null, errors };
  }
  points.sort((left, right) => left.time.localeCompare(right.time));
  return { curve: { input: "timeOfDay", points }, errors: [] };
}

function isCurveTransition(value: unknown): value is CurveTransition {
  return CURVE_TRANSITIONS.includes(value as CurveTransition);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toSecondsOfDay(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours! * 3600 + minutes! * 60;
}

/** Seconds from one time of day to the next occurrence of another. */
function secondsForward(from: number, to: number): number {
  return (to - from + SECONDS_PER_DAY) % SECONDS_PER_DAY;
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
  MIN_CURVE_POINTS,
  evaluateOutputCurve,
  evaluateOutputCurveAt,
  parseOutputCurve,
};
export type { CurveTransition, OutputCurve, TimeOfDayCurve, TimeOfDayPoint };
