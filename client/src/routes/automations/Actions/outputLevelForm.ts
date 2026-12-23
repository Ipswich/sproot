import {
  evaluateOutputCurveAt,
  MAX_OFFSET_SECONDS,
  MIN_CURVE_POINTS,
  parseOutputCurve,
  pointSecondsOfDay,
  secondsOfCycle,
  type CurveTransition,
  type SensorCurve,
  type CycleCurve,
  type OutputCurve,
  type SensorPoint,
  type SunCurve,
  type TimedCurve,
  type TimeOfDayCurve,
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
import { MONTHS } from "../Conditions/conditionOptions";
import {
  describeReading,
  toSensorCurve,
  toSensorValues,
  toShownReading,
  type SensorValues,
} from "./sensorLevelForm";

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

export interface CyclePointValues {
  /** Tells the rows of the form apart. */
  key: number;
  /** How far into the cycle the point is, from 0 to 1, so that it moves along with the length. */
  position: number;
  level: number | "";
  transition: CurveTransition;
}

export interface CycleValues {
  everySeconds: number;
  points: CyclePointValues[];
}

/** A curve that follows the sun. The latitude is a string while it is not a number yet. */
export type SunValues = Omit<SunCurve, "input" | "latitude"> & {
  latitude: number | string;
};

/** The limits on a curve. For an output that is not PWM, only the minimum is used: the level it turns on at. */
export interface RangeValues extends Pick<OutputRange, "fit" | "belowMinimum"> {
  /** Always on for an output that is not PWM, whose minimum is the level that turns it on. */
  isOn: boolean;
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

/** What an output action sets its output to. Each kind keeps its values while another is shown. */
export interface OutputLevelValues {
  kind: "fixed" | "curve" | "cycle" | "sun" | "sensor";
  value: number;
  points: CurvePointValues[];
  cycle: CycleValues;
  /** Null until it is first shown, when it starts from the location. */
  sun: SunValues | null;
  /** Null until it is first shown, when it starts from the first sensor. */
  sensor: SensorValues | null;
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

export type CyclePreset = "wave" | "triangle" | "square" | "sawtooth";

export const CYCLE_PRESET_LABELS: Record<CyclePreset, string> = {
  wave: "Wave",
  triangle: "Triangle",
  square: "Square",
  sawtooth: "Sawtooth",
};

const PRESET_CYCLE_POINTS: Record<
  CyclePreset,
  [position: number, isPeak: boolean, transition: CurveTransition][]
> = {
  wave: [
    [0, false, "smooth"],
    [0.5, true, "smooth"],
  ],
  triangle: [
    [0, false, "linear"],
    [0.5, true, "linear"],
  ],
  square: [
    [0, true, "step"],
    [0.5, false, "step"],
  ],
  sawtooth: [
    [0, false, "linear"],
    [0.95, true, "step"],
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

/** A square cycle of a dimmable output goes down to half its peak, since turning it off is up to conditions. */
export function presetCyclePoints(
  preset: CyclePreset,
  peak: number,
  isPwm = true,
): CyclePointValues[] {
  const low = preset === "square" && isPwm ? Math.round(peak / 2) : 0;
  return PRESET_CYCLE_POINTS[preset].map(([position, isPeak, transition]) => ({
    key: nextKey++,
    position,
    level: isPeak ? peak : low,
    transition,
  }));
}

/** The highest level of the points, or 100 when there is none above 0. */
export function peakOf(points: { level: number | "" }[]): number {
  return Math.max(...points.map(({ level }) => level || 0)) || 100;
}

/** A new action's level: half for a dimmable output, on for one that is only switched. */
export function defaultLevel(isPwm = false): OutputLevelValues {
  return {
    kind: "fixed",
    value: isPwm ? 50 : 100,
    points: presetPoints("halfSine", 100),
    cycle: { everySeconds: 600, points: presetCyclePoints("wave", 100) },
    sun: null,
    sensor: null,
    range: toRangeValues(null, isPwm),
    variation: toVariationValues(null),
  };
}

export function toLevelValues(
  { value, curve, range, variation }: ActionLevel,
  isPwm: boolean,
): OutputLevelValues {
  const defaults = defaultLevel(isPwm);
  const varied = {
    ...defaults,
    range: toRangeValues(range, isPwm),
    variation: toVariationValues(variation),
  };
  switch (curve?.input) {
    case "timeOfDay":
      return {
        ...varied,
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
      };
    case "cycle":
      return {
        ...varied,
        kind: "cycle",
        cycle: {
          everySeconds: curve.everySeconds,
          points: curve.points.map(({ atSeconds, level, transition }) => ({
            key: nextKey++,
            position: atSeconds / curve.everySeconds,
            level,
            transition,
          })),
        },
      };
    case "sun": {
      const { latitude, date, noon, fullSun } = curve;
      return { ...varied, kind: "sun", sun: { latitude, date, noon, fullSun } };
    }
    case "sensor":
      return { ...varied, kind: "sensor", sensor: toSensorValues(curve) };
    default:
      return isPwm && variation
        ? { ...varied, value: value ?? 0 }
        : { ...defaults, value: applyOutputRange(value ?? 0, range) };
  }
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
  const curve = {
    curve: () => toCurve(values.points),
    cycle: () => toCycle(values.cycle),
    sun: () => values.sun && toSun(values.sun),
    sensor: () => values.sensor && toSensorCurve(values.sensor),
  }[values.kind]();
  return curve && { curve, ...modifiers };
}

/** Whether a level has random changes that can do something. A switched output is on at any fixed level. */
export function isVaried(
  { kind, variation }: OutputLevelValues,
  isPwm: boolean,
): boolean {
  return (
    (kind !== "fixed" || isPwm) &&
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
      ? "Must be equal or greater than the minimum duration"
      : isAbove(events.maxMinutes, events.everyMinutes)
        ? `Must fit within the ${events.direction === "up" ? "boost" : "dip"} window`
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
export function flatCurve(level: number): TimedCurve {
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
      isOn: true,
      minimum: hasThreshold ? Math.max(range.minimum, 1) : 1,
      maximum: 100,
      fit: "clamp",
      belowMinimum: "off",
    };
  }
  return {
    isOn: range != null,
    minimum: 0,
    maximum: 100,
    fit: "clamp",
    belowMinimum: "hold",
    ...range,
  };
}

/** The range to send, or null when it limits nothing. */
export function toRange(
  { isOn, minimum, maximum, fit, belowMinimum }: RangeValues,
  isPwm: boolean,
): OutputRange | null {
  const lowest = isPwm ? 0 : 1;
  if (
    !isOn ||
    minimum === "" ||
    maximum === "" ||
    (minimum <= lowest && maximum === 100)
  ) {
    return null;
  }
  return { minimum, maximum, fit, belowMinimum };
}

export function rangeErrors({ isOn, minimum, maximum }: RangeValues): {
  minimum: string | null;
  maximum: string | null;
} {
  if (!isOn) {
    return { minimum: null, maximum: null };
  }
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

export function toCurve(points: CurvePointValues[]): TimeOfDayCurve | null {
  const { curve } = parseOutputCurve({
    input: "timeOfDay",
    points: points.map(({ time, offsetMinutes, level, transition }) => ({
      time,
      ...(isDynamicTimePoint(time) && offsetMinutes
        ? { offsetSeconds: offsetMinutes * 60 }
        : {}),
      level,
      transition,
    })),
  });
  return curve?.input === "timeOfDay" ? curve : null;
}

/** How many whole seconds after the start of its cycle a point is. */
export function secondsInCycle(
  { position }: Pick<CyclePointValues, "position">,
  everySeconds: number,
): number {
  const seconds = Math.round(position * everySeconds);
  return position < 1 ? Math.min(seconds, everySeconds - 1) : seconds;
}

export function toCycle({
  everySeconds,
  points,
}: CycleValues): CycleCurve | null {
  const { curve } = parseOutputCurve({
    input: "cycle",
    everySeconds,
    points: points.map((point) => ({
      atSeconds: secondsInCycle(point, everySeconds),
      level: point.level,
      transition: point.transition,
    })),
  });
  return curve?.input === "cycle" ? curve : null;
}

/** The sun at your latitude and solar noon, or at the equator and 12:00 when the location is not set. */
export function defaultSun(latitude: number | undefined): SunValues {
  return {
    latitude: latitude ?? 0,
    date: null,
    noon: latitude == null ? "12:00" : null,
    fullSun: "year",
  };
}

export function toSun(sun: SunValues): SunCurve | null {
  if (sunErrors(sun).latitude) {
    return null;
  }
  const { curve } = parseOutputCurve({
    input: "sun",
    ...sun,
    latitude: Number(sun.latitude),
  });
  return curve?.input === "sun" ? curve : null;
}

export function sunErrors({ latitude, noon }: SunValues): {
  latitude: string | null;
  noon: string | null;
} {
  const isNumber =
    String(latitude).trim() !== "" && Number.isFinite(Number(latitude));
  return {
    latitude: isNumber ? null : "Enter a latitude",
    noon: noon === "" ? "Enter a time" : null,
  };
}

/** A date as a curve takes it: MM-DD. */
export function toMonthAndDay(month: number, day: number): string {
  return [month, day].map((part) => String(part).padStart(2, "0")).join("-");
}

export function describeLatitude(latitude: number): string {
  return latitude === 0
    ? "The equator"
    : `${Math.abs(latitude)}° ${latitude > 0 ? "north" : "south"}`;
}

/** What is wrong with each field of a cycle's points, in the order of the points. */
export function cyclePointErrors({
  everySeconds,
  points,
}: CycleValues): { place: string | null; level: string | null }[] {
  const places = points.map((point) => secondsInCycle(point, everySeconds));
  return points.map(({ level }, index) => ({
    place:
      places[index]! >= everySeconds
        ? "After the end"
        : places.indexOf(places[index]!) !== index
          ? "Already used"
          : null,
    level: level === "" ? "Enter a level" : null,
  }));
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
  const { middle, transition } = longestGap(
    points.flatMap(({ transition, ...point }) => {
      const start = minutesToday({ ...point, transition });
      return start == null ? [] : [{ start, transition }];
    }),
    MINUTES_PER_DAY,
  ) ?? { middle: MINUTES_PER_DAY / 2, transition: points[0]!.transition };
  const added: CurvePointValues = {
    key: nextKey++,
    time: toTime(middle),
    offsetMinutes: "",
    level: evaluateOutputCurveAt(curve, middle * 60, eventTimes),
    transition,
  };
  return [...points, added].sort(
    (left, right) =>
      (minutesToday(left) ?? MINUTES_PER_DAY) -
      (minutesToday(right) ?? MINUTES_PER_DAY),
  );
}

/** Adds a point on a cycle, in the middle of the longest gap, and puts the points in order. */
export function addCyclePoint(cycle: CycleValues): CycleValues {
  const curve = toCycle(cycle);
  if (curve == null) {
    return cycle;
  }
  const { everySeconds, points } = cycle;
  const { middle, transition } = longestGap(
    points.map((point) => ({
      start: secondsInCycle(point, everySeconds),
      transition: point.transition,
    })),
    everySeconds,
  )!;
  const added: CyclePointValues = {
    key: nextKey++,
    position: middle / everySeconds,
    level: evaluateOutputCurveAt(curve, middle),
    transition,
  };
  return {
    ...cycle,
    points: [...points, added].sort(
      (left, right) => left.position - right.position,
    ),
  };
}

/** The middle of the longest time without a point in a period that repeats, or null when it has no points. */
function longestGap(
  points: { start: number; transition: CurveTransition }[],
  length: number,
): { middle: number; transition: CurveTransition } | null {
  const placed = [...points].sort((left, right) => left.start - right.start);
  const gaps = placed.map(({ start, transition }, index) => {
    const end = placed[(index + 1) % placed.length]!.start;
    const gap = placed.length === 1 ? length : (end - start + length) % length;
    return {
      gap,
      middle: (start + Math.floor(gap / 2)) % length,
      transition,
    };
  });
  return gaps.reduce<(typeof gaps)[number] | null>(
    (best, gap) => (best == null || gap.gap > best.gap ? gap : best),
    null,
  );
}

export function canRemovePoint(points: unknown[]): boolean {
  return points.length > MIN_CURVE_POINTS;
}

/** Whether a curve only turns its output on and off, which a condition can do too. */
export function onlySwitches(
  curve: TimeOfDayCurve | CycleCurve | SensorCurve,
  range: OutputRange | null,
  isPwm: boolean,
): boolean {
  if (!isPwm) {
    return true;
  }
  const levels = new Set(
    curve.points.map(({ level }) => applyOutputRange(level, range)),
  );
  return (
    levels.size === 2 &&
    levels.has(0) &&
    curve.points.every(({ transition }) => transition === "step")
  );
}

/** How many cycles the preview of a cycle shows. */
export const PREVIEW_CYCLES = 3;

export interface CurvePreviewPoint extends Record<string, number> {
  /** Since the start of the day, or of the first cycle shown. */
  minutes: number;
  /** The curve before its variation and range, or with its variation for an output that is not PWM. */
  curve: number;
  /** What the action asks for, after the variation and range. */
  requested: number;
  /** What the output does, after its automation timeout. */
  output: number;
}

/**
 * Today's curve from midnight to midnight, or cycles from the start of the current one, and
 * what the output does with it when the automation is active throughout: it varies, stays in the
 * action's range, holds each value for its automation timeout, and only turns on or off when it is not
 * PWM.
 */
export function previewCurve(
  curve: TimedCurve,
  {
    isPwm,
    range = null,
    variation = null,
    now = new Date(),
    timeoutSeconds = 0,
    eventTimes = null,
  }: {
    isPwm: boolean;
    range?: OutputRange | null | undefined;
    variation?: OutputVariation | null | undefined;
    /** Decides which day or cycles to show, and with that how the variation turns out. */
    now?: Date;
    timeoutSeconds?: number;
    eventTimes?: EventTimes | null;
  },
): CurvePreviewPoint[] {
  const { count, stepSeconds, periodSeconds, momentAt } = previewSteps(
    curve,
    now,
  );
  const shownSteps =
    curve.input !== "cycle" && variation == null ? PREVIEW_STEP_MINUTES : 1;
  const preview: CurvePreviewPoint[] = [];
  let output: number | null = null;
  let changedAt = 0;
  for (let index = 0; index <= count; index++) {
    const seconds = index * stepSeconds;
    const level = evaluateOutputCurveAt(
      curve,
      seconds % periodSeconds,
      eventTimes ?? {},
      now,
    );
    const varied = applyOutputVariation(level, variation, momentAt(seconds));
    const requested = outputValue(applyOutputRange(varied, range), isPwm);
    if (
      output == null ||
      (requested !== output && seconds - changedAt >= timeoutSeconds)
    ) {
      output = requested;
      changedAt = seconds;
    }
    if (index % shownSteps === 0) {
      preview.push({
        minutes: seconds / 60,
        curve: isPwm ? level : varied,
        requested,
        output,
      });
    }
  }
  return preview;
}

function previewSteps(curve: TimedCurve, now: Date) {
  if (curve.input === "cycle") {
    const { everySeconds } = curve;
    const start = cycleStart(curve, now);
    const stepSeconds = Math.max(1, Math.ceil(everySeconds / 200));
    return {
      count: Math.floor((PREVIEW_CYCLES * everySeconds) / stepSeconds),
      stepSeconds,
      periodSeconds: everySeconds,
      momentAt: (seconds: number) => new Date(start + seconds * 1000),
    };
  }
  return {
    count: MINUTES_PER_DAY,
    stepSeconds: 60,
    periodSeconds: MINUTES_PER_DAY * 60,
    momentAt: (seconds: number) =>
      new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, seconds),
  };
}

/** When the cycle that `now` is in started, as a timestamp. */
export function cycleStart(curve: CycleCurve, now: Date): number {
  const started = now.getTime() - secondsOfCycle(curve, now) * 1000;
  return Math.round(started / 1000) * 1000;
}

/** Whether a cycle is so short that an output with this timeout only gets to a few parts of it. */
export function isTooShortForTimeout(
  { everySeconds }: CycleCurve,
  timeoutSeconds: number,
): boolean {
  return everySeconds < timeoutSeconds * 4;
}

/** A duration in at most two units, such as "90 min", "45 sec" or "2 min 30 sec". */
export function describeDuration(seconds: number): string {
  const wholeSeconds = Math.round(seconds);
  const minutes = Math.floor(wholeSeconds / 60);
  const rest = wholeSeconds % 60;
  return (
    [minutes > 0 ? `${minutes} min` : "", rest > 0 ? `${rest} sec` : ""]
      .filter(Boolean)
      .join(" ") || "0"
  );
}

export function describeMinutes(minutes: number): string {
  return formatMilitaryTime(toTime(minutes % MINUTES_PER_DAY)) ?? "";
}

/** The lowest level at which an output that is not PWM is on. */
export function turnOnLevel(range: OutputRange | null): number {
  return Math.max(1, range?.minimum ?? 1);
}

/** A level as the output shows it: a percentage, or on and off for one that is only switched. */
export function describeValue(level: number, isPwm: boolean): string {
  if (isPwm) {
    return `${level}%`;
  }
  return level > 0 ? "On" : "Off";
}

/** What an action does. A curve that follows a sensor needs the sensor's name. */
export function describeLevel(
  level: ActionLevel,
  isPwm: boolean,
  sensorName = "a sensor",
): string {
  const isRandom = level.variation != null && (isPwm || level.curve != null);
  return `${describeSource(level, isPwm, sensorName)}${isRandom ? ", with random variation" : ""}`;
}

function describeSource(
  { value, curve, range }: ActionLevel,
  isPwm: boolean,
  sensorName: string,
): string {
  if (curve) {
    const source = describeKind(curve, sensorName);
    if (!isPwm) {
      const { minimum } = toRangeValues(range, isPwm);
      return minimum !== "" && minimum > 1
        ? `Turn on while ${curve.input === "sensor" ? `the curve of ${source}` : source} is at ${minimum}% or more`
        : `Turn on and off with ${source}`;
    }
    if (curve.input === "sun") {
      const maximum = range?.maximum ?? 100;
      return `Follow ${source}${maximum < 100 ? `, up to ${maximum}%` : ""}`;
    }
    if (curve.input === "sensor") {
      const describePoint = ({ reading, level }: SensorPoint) =>
        `${applyOutputRange(level, range)}% at ${describeReading(toShownReading(reading, curve.readingType), curve.readingType)}`;
      return `Follow ${source}, from ${describePoint(curve.points[0]!)} to ${describePoint(curve.points.at(-1)!)}`;
    }
    const levels = curve.points.map(({ level }) =>
      applyOutputRange(level, range),
    );
    return `Follow ${source} from ${Math.min(...levels)}% to ${Math.max(...levels)}%`;
  }
  const level = applyOutputRange(value ?? 0, range);
  return isPwm
    ? `Set level to ${level}%`
    : `Turn ${describeValue(level, false)}`;
}

function describeKind(curve: OutputCurve, sensorName: string): string {
  if (curve.input === "sensor") {
    return `the ${curve.readingType} of ${sensorName}`;
  }
  if (curve.input === "sun") {
    const [month, day] = curve.date?.split("-").map(Number) ?? [];
    const date = month && day ? ` on ${MONTHS[month - 1]} ${day}` : "";
    return `the sun at ${describeLatitude(curve.latitude).toLowerCase()}${date}`;
  }
  return curve.input === "cycle"
    ? `a ${describeDuration(curve.everySeconds)} cycle`
    : "a daily curve";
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
