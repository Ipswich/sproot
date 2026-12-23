import {
  evaluateOutputCurveAt,
  MIN_CURVE_POINTS,
  parseOutputCurve,
  type CurveTransition,
  type OutputCurve,
} from "@sproot/common/automation/OutputCurve";
import type { SDBOutputAction } from "@sproot/common/database/SDBOutputAction";
import { formatMilitaryTime } from "@sproot/common/utility/TimeMethods";
import type { OutputLevel } from "../../../requests/automations";

export interface CurvePointValues {
  /** Tells the rows of the form apart. */
  key: number;
  time: string;
  level: number | "";
  transition: CurveTransition;
}

/** What an output action sets its output to. Both kinds keep their values while the other is shown. */
export interface OutputLevelValues {
  kind: "fixed" | "curve";
  value: number;
  points: CurvePointValues[];
}

export type CurvePreset = "halfSine" | "ramp" | "softEdges";

export const CURVE_PRESET_LABELS: Record<CurvePreset, string> = {
  halfSine: "Half sine",
  ramp: "Up and down",
  softEdges: "Soft on and off",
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
};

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
  };
}

export function toLevelValues(
  { value, curve }: Pick<SDBOutputAction, "value" | "curve">,
  isPwm: boolean,
): OutputLevelValues {
  const defaults = defaultLevel(isPwm);
  return curve
    ? {
        ...defaults,
        kind: "curve",
        points: curve.points.map((point) => ({ ...point, key: nextKey++ })),
      }
    : { ...defaults, value: value ?? 0 };
}

/** The level to send, or null while the curve has errors. */
export function toOutputLevel(values: OutputLevelValues): OutputLevel | null {
  if (values.kind === "fixed") {
    return { value: values.value };
  }
  const curve = toCurve(values.points);
  return curve && { curve };
}

export function toCurve(points: CurvePointValues[]): OutputCurve | null {
  return parseOutputCurve({ input: "timeOfDay", points }).curve;
}

/** What is wrong with a point's time and level, in the order of the points. */
export function pointErrors(
  points: CurvePointValues[],
): { time: string | null; level: string | null }[] {
  return points.map(({ time, level }, index) => ({
    time: !time
      ? "Enter a time"
      : points.findIndex((point) => point.time === time) !== index
        ? "Already used"
        : null,
    level: level === "" ? "Enter a level" : null,
  }));
}

/** Adds a point on the curve, in the middle of the longest gap, and puts the points in time order. */
export function addPoint(points: CurvePointValues[]): CurvePointValues[] {
  const curve = toCurve(points);
  if (curve == null) {
    return points;
  }
  const gaps = curve.points.map((point, index) => {
    const start = toMinutes(point.time);
    const end = toMinutes(
      curve.points[(index + 1) % curve.points.length]!.time,
    );
    return {
      start,
      length: (end - start + MINUTES_PER_DAY) % MINUTES_PER_DAY,
      transition: point.transition,
    };
  });
  const longest = gaps.reduce((best, gap) =>
    gap.length > best.length ? gap : best,
  );
  const minutes =
    (longest.start + Math.floor(longest.length / 2)) % MINUTES_PER_DAY;
  return [
    ...points,
    {
      key: nextKey++,
      time: toTime(minutes),
      level: evaluateOutputCurveAt(curve, minutes * 60),
      transition: longest.transition,
    },
  ].sort((left, right) => left.time.localeCompare(right.time));
}

export function canRemovePoint(points: CurvePointValues[]): boolean {
  return points.length > MIN_CURVE_POINTS;
}

export interface CurvePreviewPoint {
  minutes: number;
  curve: number;
  output: number;
}

/**
 * The curve from midnight to midnight, and what the output does with it when the automation is active throughout: it holds each
 * value for its automation timeout, and only turns on or off when it is not PWM.
 */
export function previewCurve(
  curve: OutputCurve,
  isPwm: boolean,
  timeoutSeconds: number,
): CurvePreviewPoint[] {
  const preview: CurvePreviewPoint[] = [];
  let output: number | null = null;
  let changedAt = 0;
  for (let minutes = 0; minutes <= MINUTES_PER_DAY; minutes++) {
    const level = evaluateOutputCurveAt(
      curve,
      (minutes % MINUTES_PER_DAY) * 60,
    );
    const wanted = outputValue(level, isPwm);
    if (
      output == null ||
      (wanted !== output && (minutes - changedAt) * 60 >= timeoutSeconds)
    ) {
      output = wanted;
      changedAt = minutes;
    }
    if (minutes % PREVIEW_STEP_MINUTES === 0) {
      preview.push({ minutes, curve: level, output });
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

export function describeLevel(
  { value, curve }: Pick<SDBOutputAction, "value" | "curve">,
  isPwm: boolean,
): string {
  if (curve) {
    if (!isPwm) {
      return "Turn on and off with a daily curve";
    }
    const levels = curve.points.map(({ level }) => level);
    return `Follow a daily curve from ${Math.min(...levels)}% to ${Math.max(...levels)}%`;
  }
  return isPwm
    ? `Set level to ${value}%`
    : `Turn ${describeValue(value ?? 0, false)}`;
}

function outputValue(level: number, isPwm: boolean): number {
  if (isPwm) {
    return level;
  }
  return level > 0 ? 100 : 0;
}

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours! * 60 + minutes!;
}

function toTime(minutes: number): string {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}
