import {
  evaluateOutputCurveAt,
  MAX_OFFSET_SECONDS,
  MIN_CURVE_POINTS,
  parseOutputCurve,
  pointSecondsOfDay,
  type CurveTransition,
  type OutputCurve,
} from "@sproot/common/automation/OutputCurve";
import {
  applyOutputRange,
  type OutputRange,
} from "@sproot/common/automation/OutputRange";
import {
  applyOutputVariation,
  randomSeed,
  type OutputVariation,
} from "@sproot/common/automation/OutputVariation";
import {
  isDynamicTimePoint,
  type DynamicTimePoint,
  type EventTimes,
} from "@sproot/common/automation/TimeConditionTimePoints";
import type { SDBOutputAction } from "@sproot/common/database/SDBOutputAction";
import { formatMilitaryTime } from "@sproot/common/utility/TimeMethods";
import type { OutputLevel } from "../../../requests/automations";

export interface CurvePointValues {
  /** Tells the rows of the form apart. */
  key: number;
  /** A clock time as HH:MM, or a solar or lunar event. */
  time: string;
  /** Only a solar or lunar event has an offset. */
  offsetMinutes: number | "";
  level: number | "";
  transition: CurveTransition;
}

/** The limits on a curve. For an output that is not PWM, only the minimum is used: the level it turns on at. */
export interface RangeValues extends Pick<OutputRange, "fit" | "belowMinimum"> {
  minimum: number | "";
  maximum: number | "";
}

export type EventDirection = "down" | "up";

/** Random changes to a level. Drift and events keep their values while they are off. */
export interface VariationValues {
  seed: number;
  drift: { isOn: boolean; amount: number | ""; everyMinutes: number | "" };
  events: {
    isOn: boolean;
    direction: EventDirection;
    amount: number | "";
    everyMinutes: number | "";
    minMinutes: number | "";
    maxMinutes: number | "";
  };
}

type ActionLevel = Pick<
  SDBOutputAction,
  "value" | "curve" | "range" | "variation"
>;

/** What an output action sets its output to. Both kinds keep their values while the other is shown. */
export interface OutputLevelValues {
  kind: "fixed" | "curve";
  value: number;
  points: CurvePointValues[];
  range: RangeValues;
  variation: VariationValues;
}

export type CurvePreset = "halfSine" | "ramp" | "softEdges" | "daylight";

export const CURVE_PRESET_LABELS: Record<CurvePreset, string> = {
  halfSine: "Half sine",
  ramp: "Up and down",
  softEdges: "Soft on and off",
  daylight: "Sunrise to sunset",
};

const PRESET_POINTS: Record<
  CurvePreset,
  [time: string, isPeak: boolean, transition: CurveTransition][]
> = {
  halfSine: [
    ["06:00", false, "easeOut"],
    ["12:00", true, "easeIn"],
    ["18:00", false, "step"],
  ],
  ramp: [
    ["06:00", false, "linear"],
    ["12:00", true, "linear"],
    ["18:00", false, "step"],
  ],
  softEdges: [
    ["06:00", false, "smooth"],
    ["08:00", true, "step"],
    ["18:00", true, "smooth"],
    ["20:00", false, "step"],
  ],
  daylight: [
    ["sunrise", false, "easeOut"],
    ["solarNoon", true, "easeIn"],
    ["sunset", false, "step"],
  ],
};

const MAIN_EVENTS: DynamicTimePoint[] = ["sunrise", "solarNoon", "sunset"];

const MINUTES_PER_DAY = 24 * 60;
const PREVIEW_STEP_MINUTES = 5;

let nextKey = 0;

export function presetPoints(
  preset: CurvePreset,
  peak: number,
): CurvePointValues[] {
  return PRESET_POINTS[preset].map(([time, isPeak, transition]) => ({
    key: nextKey++,
    time,
    offsetMinutes: "",
    level: isPeak ? peak : 0,
    transition,
  }));
}

/** The highest level of the points, or 100 when there is none above 0. */
export function peakOf(points: CurvePointValues[]): number {
  return Math.max(...points.map(({ level }) => level || 0)) || 100;
}

/** A new action's level: half for a dimmable output, on for one that is only switched. */
export function defaultLevel(isPwm = false): OutputLevelValues {
  return {
    kind: "fixed",
    value: isPwm ? 50 : 100,
    points: presetPoints("halfSine", 100),
    range: toRangeValues(null, isPwm),
    variation: toVariationValues(null),
  };
}

export function toLevelValues(
  { value, curve, range, variation }: ActionLevel,
  isPwm: boolean,
): OutputLevelValues {
  const defaults = defaultLevel(isPwm);
  return curve
    ? {
        ...defaults,
        kind: "curve",
        points: curve.points.map(
          ({ time, offsetSeconds, level, transition }) => ({
            key: nextKey++,
            time,
            offsetMinutes: offsetSeconds ? offsetSeconds / 60 : "",
            level,
            transition,
          }),
        ),
        range: toRangeValues(range, isPwm),
        variation: toVariationValues(variation),
      }
    : isPwm && variation
      ? {
          ...defaults,
          value: value ?? 0,
          range: toRangeValues(range, isPwm),
          variation: toVariationValues(variation),
        }
      : { ...defaults, value: applyOutputRange(value ?? 0, range) };
}

/**
 * The level to send, or null while it has errors. A fixed level has a variation only when its output is
 * PWM, and a range only when it varies.
 */
export function toOutputLevel(
  values: OutputLevelValues,
  isPwm: boolean,
): OutputLevel | null {
  if (values.kind === "fixed" && !isVaried(values, isPwm)) {
    return { value: values.value, range: null, variation: null };
  }
  if (!isVariationValid(values.variation) || !isRangeValid(values.range)) {
    return null;
  }
  const modifiers = {
    range: toRange(values.range, isPwm),
    variation: toVariation(values.variation),
  };
  if (values.kind === "fixed") {
    return { value: values.value, ...modifiers };
  }
  const curve = toCurve(values.points);
  return curve && { curve, ...modifiers };
}

/** Whether a level has random changes that can do something. A switched output is on at any fixed level. */
export function isVaried(
  { kind, variation }: OutputLevelValues,
  isPwm: boolean,
): boolean {
  return (
    (kind === "curve" || isPwm) &&
    (variation.drift.isOn || variation.events.isOn)
  );
}

function toVariationValues(
  variation: OutputVariation | null | undefined,
): VariationValues {
  const { seed = randomSeed(), drift, events } = variation ?? {};
  return {
    seed,
    drift: { isOn: drift != null, amount: 10, everyMinutes: 30, ...drift },
    events: {
      isOn: events != null,
      direction: events != null && events.change > 0 ? "up" : "down",
      amount: Math.abs(events?.change ?? 50),
      everyMinutes: events?.everyMinutes ?? 60,
      minMinutes: events?.minMinutes ?? 5,
      maxMinutes: events?.maxMinutes ?? 15,
    },
  };
}

/** The variation to send, or null when it is off or has errors. */
export function toVariation(values: VariationValues): OutputVariation | null {
  const { seed, drift, events } = values;
  if (!isVariationValid(values) || (!drift.isOn && !events.isOn)) {
    return null;
  }
  return {
    seed,
    ...(drift.isOn
      ? {
          drift: {
            amount: Number(drift.amount),
            everyMinutes: Number(drift.everyMinutes),
          },
        }
      : {}),
    ...(events.isOn
      ? {
          events: {
            change:
              Number(events.amount) * (events.direction === "up" ? 1 : -1),
            everyMinutes: Number(events.everyMinutes),
            minMinutes: Number(events.minMinutes),
            maxMinutes: Number(events.maxMinutes),
          },
        }
      : {}),
  };
}

/** What is wrong with each field of the drift and events that are on. */
export function variationErrors({ drift, events }: VariationValues) {
  const missing = (isOn: boolean, value: number | "", message: string) =>
    isOn && value === "" ? message : null;
  const isAbove = (value: number | "", limit: number | "") =>
    events.isOn && value !== "" && limit !== "" && value > limit;
  return {
    driftAmount: missing(drift.isOn, drift.amount, "Enter an amount"),
    driftEveryMinutes: missing(drift.isOn, drift.everyMinutes, "Enter a time"),
    eventAmount: missing(events.isOn, events.amount, "Enter an amount"),
    eventEveryMinutes: missing(
      events.isOn,
      events.everyMinutes,
      "Enter a time",
    ),
    eventMinMinutes: missing(events.isOn, events.minMinutes, "Enter a time"),
    eventMaxMinutes: isAbove(events.minMinutes, events.maxMinutes)
      ? "Must be the shortest or more"
      : isAbove(events.maxMinutes, events.everyMinutes)
        ? "Must fit in the time between events"
        : missing(events.isOn, events.maxMinutes, "Enter a time"),
  };
}

export function isVariationValid(variation: VariationValues): boolean {
  return Object.values(variationErrors(variation)).every(
    (error) => error == null,
  );
}

/** Whether a variation has changes shorter than the time an output must wait between changes. */
export function isFasterThanTimeout(
  { drift, events }: OutputVariation,
  timeoutSeconds: number,
): boolean {
  return (
    Math.min(drift?.everyMinutes ?? Infinity, events?.minMinutes ?? Infinity) *
      60 <
    timeoutSeconds
  );
}

/** A curve that stays at one level, to preview a fixed level with. */
export function flatCurve(level: number): OutputCurve {
  return {
    input: "timeOfDay",
    points: [
      { time: "00:00", level, transition: "step" },
      { time: "12:00", level, transition: "step" },
    ],
  };
}

function toRangeValues(
  range: OutputRange | null | undefined,
  isPwm: boolean,
): RangeValues {
  if (!isPwm) {
    const hasThreshold = range?.fit === "clamp" && range.belowMinimum === "off";
    return {
      minimum: hasThreshold ? Math.max(range.minimum, 1) : 1,
      maximum: 100,
      fit: "clamp",
      belowMinimum: "off",
    };
  }
  return (
    range ?? { minimum: 0, maximum: 100, fit: "clamp", belowMinimum: "raise" }
  );
}

/** The range to send, or null when it limits nothing. */
export function toRange(
  { minimum, maximum, fit, belowMinimum }: RangeValues,
  isPwm: boolean,
): OutputRange | null {
  const lowest = isPwm ? 0 : 1;
  if (
    minimum === "" ||
    maximum === "" ||
    (minimum <= lowest && maximum === 100)
  ) {
    return null;
  }
  return { minimum, maximum, fit, belowMinimum };
}

export function rangeErrors({ minimum, maximum }: RangeValues): {
  minimum: string | null;
  maximum: string | null;
} {
  return {
    minimum: minimum === "" ? "Enter a level" : null,
    maximum:
      maximum === ""
        ? "Enter a level"
        : minimum !== "" && maximum < minimum
          ? "Must be the minimum or more"
          : null,
  };
}

export function isRangeValid(range: RangeValues): boolean {
  const { minimum, maximum } = rangeErrors(range);
  return minimum == null && maximum == null;
}

export function toCurve(points: CurvePointValues[]): OutputCurve | null {
  return parseOutputCurve({
    input: "timeOfDay",
    points: points.map(({ time, offsetMinutes, level, transition }) => ({
      time,
      ...(isDynamicTimePoint(time) && offsetMinutes
        ? { offsetSeconds: offsetMinutes * 60 }
        : {}),
      level,
      transition,
    })),
  }).curve;
}

export interface PointErrors {
  time: string | null;
  offset: string | null;
  level: string | null;
}

/** What is wrong with each field of the points, in the order of the points. */
export function pointErrors(points: CurvePointValues[]): PointErrors[] {
  const timeOf = ({ time, offsetMinutes }: CurvePointValues) =>
    isDynamicTimePoint(time) ? `${time} ${offsetMinutes || 0}` : time;
  return points.map((point, index) => ({
    time: !point.time
      ? "Enter a time"
      : points.findIndex((other) => timeOf(other) === timeOf(point)) !== index
        ? "Already used"
        : null,
    offset:
      isDynamicTimePoint(point.time) &&
      Math.abs(point.offsetMinutes || 0) * 60 > MAX_OFFSET_SECONDS
        ? `Up to ${MAX_OFFSET_SECONDS / 60} min`
        : null,
    level: point.level === "" ? "Enter a level" : null,
  }));
}

/** Seconds after midnight at which a point falls today, or null when it does not. */
function secondsToday(
  point: CurvePointValues,
  eventTimes: EventTimes,
): number | null {
  return pointSecondsOfDay(
    { time: point.time, offsetSeconds: (point.offsetMinutes || 0) * 60 },
    eventTimes,
  );
}

/** Moves a point from a clock time to whichever of sunrise, solar noon and sunset is closest to it today. */
export function toEventPoint(
  point: CurvePointValues,
  eventTimes: EventTimes,
): CurvePointValues {
  const seconds = point.time ? (secondsToday(point, eventTimes) ?? 0) : 0;
  const distanceTo = (event: DynamicTimePoint) =>
    Math.abs((eventTimes[event] ?? Infinity) - seconds);
  const time = MAIN_EVENTS.reduce((closest, event) =>
    distanceTo(event) < distanceTo(closest) ? event : closest,
  );
  return { ...point, time, offsetMinutes: "" };
}

/** Moves a point from an event to the clock time it falls at today. */
export function toClockPoint(
  point: CurvePointValues,
  eventTimes: EventTimes,
): CurvePointValues {
  const seconds = secondsToday(point, eventTimes);
  return {
    ...point,
    time: seconds == null ? "" : toTime(Math.floor(seconds / 60)),
    offsetMinutes: "",
  };
}

/** When a point at an event falls today, or null for one at a clock time. */
export function describeEventToday(
  point: CurvePointValues,
  eventTimes: EventTimes | null,
): { text: string; isSkipped: boolean } | null {
  if (!isDynamicTimePoint(point.time)) {
    return null;
  }
  if (eventTimes == null) {
    return { text: "Left out: the location is not set", isSkipped: true };
  }
  const seconds = secondsToday(point, eventTimes);
  return seconds == null
    ? { text: "Left out today: it does not happen", isSkipped: true }
    : {
        text: `Today at ${describeMinutes(Math.floor(seconds / 60))}`,
        isSkipped: false,
      };
}

/** Adds a point on today's curve, in the middle of the longest gap, and puts the points in today's order. */
export function addPoint(
  points: CurvePointValues[],
  eventTimes: EventTimes = {},
): CurvePointValues[] {
  const curve = toCurve(points);
  if (curve == null) {
    return points;
  }
  const minutesToday = (point: CurvePointValues) => {
    const seconds = secondsToday(point, eventTimes);
    return seconds == null ? null : Math.floor(seconds / 60);
  };
  const placed = points
    .flatMap((point) => {
      const start = minutesToday(point);
      return start == null ? [] : [{ start, transition: point.transition }];
    })
    .sort((left, right) => left.start - right.start);
  const gaps = placed.map(({ start, transition }, index) => {
    const end = placed[(index + 1) % placed.length]!.start;
    return {
      start,
      length:
        placed.length === 1
          ? MINUTES_PER_DAY
          : (end - start + MINUTES_PER_DAY) % MINUTES_PER_DAY,
      transition,
    };
  });
  const longest = gaps.reduce(
    (best, gap) => (gap.length > best.length ? gap : best),
    gaps[0] ?? {
      start: 0,
      length: MINUTES_PER_DAY,
      transition: points[0]!.transition,
    },
  );
  const minutes =
    (longest.start + Math.floor(longest.length / 2)) % MINUTES_PER_DAY;
  const added: CurvePointValues = {
    key: nextKey++,
    time: toTime(minutes),
    offsetMinutes: "",
    level: evaluateOutputCurveAt(curve, minutes * 60, eventTimes),
    transition: longest.transition,
  };
  return [...points, added].sort(
    (left, right) =>
      (minutesToday(left) ?? MINUTES_PER_DAY) -
      (minutesToday(right) ?? MINUTES_PER_DAY),
  );
}

export function canRemovePoint(points: CurvePointValues[]): boolean {
  return points.length > MIN_CURVE_POINTS;
}

export interface CurvePreviewPoint {
  minutes: number;
  /** The curve before its variation and range. */
  curve: number;
  /** What the action asks for, after the variation and range. */
  requested: number;
  /** What the output does, after its automation timeout. */
  output: number;
}

/**
 * Today's curve from midnight to midnight, and what the output does with it when the automation is active
 * throughout: it varies, stays in the action's range, holds each value for its automation timeout, and only
 * turns on or off when it is not PWM.
 */
export function previewCurve(
  curve: OutputCurve,
  {
    isPwm,
    range = null,
    variation = null,
    day = new Date(),
    timeoutSeconds = 0,
    eventTimes = null,
  }: {
    isPwm: boolean;
    range?: OutputRange | null | undefined;
    variation?: OutputVariation | null | undefined;
    /** Any moment of the day to show, which decides how the variation turns out. */
    day?: Date;
    timeoutSeconds?: number;
    eventTimes?: EventTimes | null;
  },
): CurvePreviewPoint[] {
  const preview: CurvePreviewPoint[] = [];
  let output: number | null = null;
  let changedAt = 0;
  const step = variation == null ? PREVIEW_STEP_MINUTES : 1;
  for (let minutes = 0; minutes <= MINUTES_PER_DAY; minutes++) {
    const level = evaluateOutputCurveAt(
      curve,
      (minutes % MINUTES_PER_DAY) * 60,
      eventTimes ?? {},
    );
    const moment = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      0,
      minutes,
    );
    const varied = applyOutputVariation(level, variation, moment);
    const requested = outputValue(applyOutputRange(varied, range), isPwm);
    if (
      output == null ||
      (requested !== output && (minutes - changedAt) * 60 >= timeoutSeconds)
    ) {
      output = requested;
      changedAt = minutes;
    }
    if (minutes % step === 0) {
      preview.push({ minutes, curve: level, requested, output });
    }
  }
  return preview;
}

export function describeMinutes(minutes: number): string {
  return formatMilitaryTime(toTime(minutes % MINUTES_PER_DAY)) ?? "";
}

/** A level as the output shows it: a percentage, or on and off for one that is only switched. */
export function describeValue(level: number, isPwm: boolean): string {
  if (isPwm) {
    return `${level}%`;
  }
  return level > 0 ? "On" : "Off";
}

export function describeLevel(level: ActionLevel, isPwm: boolean): string {
  const isRandom = level.variation != null && (isPwm || level.curve != null);
  return `${describeSource(level, isPwm)}${isRandom ? ", with random variation" : ""}`;
}

function describeSource(
  { value, curve, range }: ActionLevel,
  isPwm: boolean,
): string {
  if (curve) {
    if (!isPwm) {
      const { minimum } = toRangeValues(range, isPwm);
      return minimum !== "" && minimum > 1
        ? `Turn on while a daily curve is at ${minimum}% or more`
        : "Turn on and off with a daily curve";
    }
    const levels = curve.points.map(({ level }) =>
      applyOutputRange(level, range),
    );
    return `Follow a daily curve from ${Math.min(...levels)}% to ${Math.max(...levels)}%`;
  }
  const level = applyOutputRange(value ?? 0, range);
  return isPwm
    ? `Set level to ${level}%`
    : `Turn ${describeValue(level, false)}`;
}

function outputValue(level: number, isPwm: boolean): number {
  if (isPwm) {
    return level;
  }
  return level > 0 ? 100 : 0;
}

function toTime(minutes: number): string {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}
