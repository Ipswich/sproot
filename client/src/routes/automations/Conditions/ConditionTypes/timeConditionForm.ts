import { isDynamicTimePoint } from "@sproot/common/automation/TimeConditionTimePoints";

export type TimeWindowType = "Once" | "Between" | "Always";
export type AnchorType = "window" | "clock" | "fixed";

/** A time of day: a clock time, or a solar or lunar event with an offset from it. */
export interface TimeExpression {
  mode: "clock" | "dynamic";
  value: string;
  offsetMinutes: number | "";
}

export interface TimeConditionValues {
  windowType: TimeWindowType;
  /** When to run for "Once", or when the window opens for "Between". */
  start: TimeExpression;
  end: TimeExpression;
  repeatMode: "Continuous" | "Periodic";
  repeatInterval: number | "";
  repeatDuration: number | "";
  anchorType: AnchorType;
  clockAnchor: TimeExpression;
  /** A local date and time, as a `datetime-local` input gives it. */
  fixedAnchor: string;
}

export interface TimeConditionRequest {
  startTime: string | null;
  startOffsetSeconds: number | null;
  endTime: string | null;
  endOffsetSeconds: number | null;
  repeatInterval: number | null;
  repeatDuration: number | null;
  phaseAnchorType: AnchorType | null;
  phaseAnchorValue: string | null;
}

const EMPTY_TIME: TimeExpression = {
  mode: "clock",
  value: "",
  offsetMinutes: "",
};

export const INITIAL_VALUES: TimeConditionValues = {
  windowType: "Between",
  start: EMPTY_TIME,
  end: EMPTY_TIME,
  repeatMode: "Continuous",
  repeatInterval: "",
  repeatDuration: "",
  anchorType: "window",
  clockAnchor: EMPTY_TIME,
  fixedAnchor: "",
};

const CLOCK_TIME = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

const isPositiveInteger = (value: number | ""): value is number =>
  value !== "" && Number.isInteger(value) && value > 0;

function repeats(values: TimeConditionValues): boolean {
  return values.windowType !== "Once" && values.repeatMode === "Periodic";
}

function timeError({ value }: TimeExpression, name: string): string | null {
  if (value === "") {
    return `${name} is required`;
  }
  return CLOCK_TIME.test(value) || isDynamicTimePoint(value)
    ? null
    : `${name} must be HH:MM or a supported solar/lunar point`;
}

function repeatDurationError(values: TimeConditionValues): string | null {
  if (!isPositiveInteger(values.repeatDuration)) {
    return "Repeat duration must be a positive whole number of minutes";
  }
  return values.repeatInterval !== "" &&
    values.repeatDuration >= values.repeatInterval
    ? "Repeat duration must be less than the interval"
    : null;
}

/** Returns what is wrong with each field that the condition uses, or null for those that are fine. */
export function validateTimeCondition(
  values: TimeConditionValues,
): Partial<Record<keyof TimeConditionValues, string | null>> {
  const repeating = repeats(values);
  return {
    start:
      values.windowType === "Always"
        ? null
        : timeError(values.start, "Start time"),
    end:
      values.windowType === "Between"
        ? timeError(values.end, "End time")
        : null,
    repeatInterval:
      repeating && !isPositiveInteger(values.repeatInterval)
        ? "Repeat interval must be a positive whole number of minutes"
        : null,
    repeatDuration: repeating ? repeatDurationError(values) : null,
    clockAnchor:
      repeating && values.anchorType === "clock"
        ? timeError(values.clockAnchor, "Anchor")
        : null,
    fixedAnchor:
      repeating &&
      values.anchorType === "fixed" &&
      Number.isNaN(new Date(values.fixedAnchor).getTime())
        ? "Fixed anchor must be a valid date and time"
        : null,
  };
}

/** Only a solar or lunar event has an offset. */
function offsetSecondsOf({ value, offsetMinutes }: TimeExpression) {
  return isDynamicTimePoint(value) && offsetMinutes ? offsetMinutes * 60 : null;
}

function anchorValueOf(values: TimeConditionValues): string | null {
  switch (values.anchorType) {
    case "window":
      return null;
    case "clock":
      return values.clockAnchor.value;
    case "fixed":
      return values.fixedAnchor;
  }
}

/** Builds the request for valid form values, leaving out the fields that the chosen options do not use. */
export function toTimeConditionRequest(
  values: TimeConditionValues,
): TimeConditionRequest {
  const start = values.windowType === "Always" ? null : values.start;
  const end = values.windowType === "Between" ? values.end : null;
  const repeating = repeats(values);

  return {
    startTime: start && start.value,
    startOffsetSeconds: start && offsetSecondsOf(start),
    endTime: end && end.value,
    endOffsetSeconds: end && offsetSecondsOf(end),
    repeatInterval: repeating ? values.repeatInterval || null : null,
    repeatDuration: repeating ? values.repeatDuration || null : null,
    phaseAnchorType: repeating ? values.anchorType : null,
    phaseAnchorValue: repeating ? anchorValueOf(values) : null,
  };
}
