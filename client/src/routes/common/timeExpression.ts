import { isDynamicTimePoint } from "@sproot/common/automation/TimeConditionTimePoints";
import { formatMilitaryTime } from "@sproot/common/utility/TimeMethods";

/** A time of day: a clock time, or a solar or lunar event with an offset from it. */
export interface TimeExpression {
  mode: "clock" | "dynamic";
  value: string;
  offsetMinutes: number | "";
}

export const EMPTY_TIME: TimeExpression = {
  mode: "clock",
  value: "",
  offsetMinutes: "",
};

const CLOCK_TIME = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

export function toTimeExpression(
  value: string | null,
  offsetSeconds: number | null | undefined,
): TimeExpression {
  return {
    mode: value !== null && isDynamicTimePoint(value) ? "dynamic" : "clock",
    value: value ?? "",
    offsetMinutes: offsetSeconds ? offsetSeconds / 60 : "",
  };
}

export function isTimeOfDay(value: string): boolean {
  return CLOCK_TIME.test(value) || isDynamicTimePoint(value);
}

/** Only a solar or lunar event has an offset. */
export function offsetSecondsOf({
  value,
  offsetMinutes,
}: TimeExpression): number | null {
  return isDynamicTimePoint(value) && offsetMinutes ? offsetMinutes * 60 : null;
}

export function formatTimeOfDay(date: Date): string {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return formatMilitaryTime(`${hours}:${minutes}`) ?? "";
}
