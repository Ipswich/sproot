import type {
  DateRangeCondition,
  TimeCondition,
} from "@sproot/common/api/v2/Schemas";
import {
  DYNAMIC_TIME_POINT_LABELS,
  isDynamicTimePoint,
  type DynamicTimePoint,
} from "@sproot/common/automation/TimeConditionTimePoints";
import { formatDateTime, formatMilitaryTime } from "../../../utils/timeFormats";
import { formatOrdinal, MONTHS } from "./conditionOptions";
import { formatTimeOfDay } from "../../common/timeExpression";
import type { SolarLunarTimesMap } from "../../common/useSolarLunarTimes";

function getDynamicTimePointLabel(
  value: string | null | undefined,
): string | null {
  if (!value || !isDynamicTimePoint(value)) {
    return null;
  }

  return DYNAMIC_TIME_POINT_LABELS[value];
}

/** Joins names as "a", "a or b" or "a, b, or c". */
export function joinWithOr(names: string[]): string {
  if (names.length <= 2) {
    return names.join(" or ");
  }
  return `${names.slice(0, -1).join(", ")}, or ${names.at(-1)}`;
}

/** Describes an offset from an event, such as "1h 30m before", or returns an empty string when there is none. */
export function describeOffset(
  offsetSeconds: number | null | undefined,
): string {
  if (!offsetSeconds) {
    return "";
  }

  const total = Math.abs(offsetSeconds);
  const parts = [
    { amount: Math.floor(total / 3600), unit: "h" },
    { amount: Math.floor((total % 3600) / 60), unit: "m" },
    { amount: total % 60, unit: "s" },
  ]
    .filter(({ amount }) => amount > 0)
    .map(({ amount, unit }) => `${amount}${unit}`);

  return `${parts.join(" ")} ${offsetSeconds > 0 ? "after" : "before"}`;
}

function describeTimePoint(
  value: string | null,
  offsetSeconds: number | null | undefined,
): string {
  const label = getDynamicTimePointLabel(value) ?? formatMilitaryTime(value);
  return [describeOffset(offsetSeconds), label].filter(Boolean).join(" ");
}

export function describeTimeWindow(condition: TimeCondition): string {
  const start = describeTimePoint(
    condition.startTime,
    condition.startOffsetSeconds,
  );
  const end = describeTimePoint(condition.endTime, condition.endOffsetSeconds);

  if (!start && !end) {
    return "Always";
  }
  return end ? `Between ${start} and ${end}` : `At ${start}`;
}

function solarLunarTimeOf(
  value: string | null,
  offsetSeconds: number | null | undefined,
  times: SolarLunarTimesMap | null,
): string | null {
  const time = times?.[value as DynamicTimePoint];
  return time
    ? formatTimeOfDay(new Date(time.getTime() + (offsetSeconds ?? 0) * 1000))
    : null;
}

/** The clock times that the window's solar and lunar events fall on today, or null when it uses none. */
export function describeEventTimes(
  condition: TimeCondition,
  times: SolarLunarTimesMap | null,
): string | null {
  const eventTimes = [
    solarLunarTimeOf(condition.startTime, condition.startOffsetSeconds, times),
    solarLunarTimeOf(condition.endTime, condition.endOffsetSeconds, times),
  ].filter((time) => time !== null);
  return eventTimes.length > 0 ? eventTimes.join(" and ") : null;
}

export function describeRepeat(condition: TimeCondition): string | null {
  const { repeatInterval, repeatDuration } = condition;
  if (repeatInterval == null || repeatDuration == null) {
    return null;
  }
  return `Every ${repeatInterval} min • Active first ${repeatDuration} min${repeatDuration === 1 ? "" : "s"}`;
}

/** Describes what a repeating condition counts its periods from, or returns null when it does not repeat. */
export function describeAnchor(
  condition: TimeCondition,
  times: SolarLunarTimesMap | null,
): string | null {
  if (condition.repeatInterval == null || condition.repeatDuration == null) {
    return null;
  }

  const value = condition.phaseAnchorValue;
  switch (condition.phaseAnchorType) {
    case "epoch":
      return "Global reference";
    case "window":
      return "Period anchor: Window start";
    case "clock": {
      const label = getDynamicTimePointLabel(value);
      if (label) {
        const time = solarLunarTimeOf(value, 0, times);
        return `Period anchor: ${label}${time ? ` (${time})` : ""}`;
      }
      return value
        ? `Period anchor: Daily at ${formatMilitaryTime(value)}`
        : null;
    }
    case "fixed":
      return value ? `Period anchor: ${formatDateTime(value)}` : null;
    default:
      return null;
  }
}

export function describeDateRange(
  range: Pick<
    DateRangeCondition,
    "startMonth" | "startDate" | "endMonth" | "endDate"
  >,
): string {
  const start = `${MONTHS[range.startMonth - 1]} ${formatOrdinal(range.startDate)}`;
  const end = `${MONTHS[range.endMonth - 1]} ${formatOrdinal(range.endDate)}`;
  return start === end
    ? `Date is ${start}`
    : `Date is between ${start} and ${end}`;
}
