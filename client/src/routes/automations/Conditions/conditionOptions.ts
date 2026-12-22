import type {
  ConditionGroupType,
  ConditionOperator,
} from "@sproot/common/automation/ConditionTypes";

export const GROUP_OPTIONS: { value: ConditionGroupType; label: string }[] = [
  { value: "allOf", label: "All Of" },
  { value: "anyOf", label: "Any Of" },
  { value: "oneOf", label: "One Of" },
];

export const OPERATOR_OPTIONS: {
  value: ConditionOperator;
  label: string;
  symbol: string;
}[] = [
  { value: "less", label: "Less than", symbol: "<" },
  { value: "lessOrEqual", label: "Less than or equal", symbol: "<=" },
  { value: "greater", label: "Greater than", symbol: ">" },
  { value: "greaterOrEqual", label: "Greater than or equal", symbol: ">=" },
  { value: "equal", label: "Equal to", symbol: "=" },
  { value: "notEqual", label: "Not equal to", symbol: "!=" },
];

/** Weekday names in bitmask order: Sunday is bit 0. */
export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** Month names in bitmask order: January is bit 0. */
export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Returns the names whose bits are set, in order. */
export function namesInBitmask(names: string[], bitmask: number): string[] {
  return names.filter((_, bit) => (bitmask & (1 << bit)) !== 0);
}

/** The most days a month (1 to 12) can have, counting February 29th. */
export function daysInMonth(month: number): number {
  return [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 31;
}

export function formatOrdinal(day: number): string {
  const isTeen = day >= 11 && day <= 13;
  const suffix = isTeen ? "th" : (["th", "st", "nd", "rd"][day % 10] ?? "th");
  return `${day}${suffix}`;
}

/** Whether the user has chosen to see temperatures in Fahrenheit. */
export function usesFahrenheit(): boolean {
  return localStorage.getItem("temperature-useAlternateUnits") === "true";
}

/** Checks a hold time in minutes, returning what is wrong with it or null. */
export function holdTimeError(minutes: number): string | null {
  return minutes >= 0 && minutes <= 1440
    ? null
    : "Hold time must be between 0 and 1440 minutes";
}
