import dayjs from "dayjs";

/** A range that is being picked can have only a start. */
export type DateRange = [start: Date | null, end: Date | null];

const NO_RANGE: DateRange = [null, null];

const clampToMinute = (value: dayjs.Dayjs, now: Date) =>
  (value.isAfter(now) ? dayjs(now) : value).startOf("minute").toDate();

function withTimeOf(day: string, time: Date | null, fallback: string) {
  return dayjs(`${day}T${time ? dayjs(time).format("HH:mm") : fallback}`);
}

/**
 * The range for the days picked in a calendar, given as "YYYY-MM-DD". Each end keeps the time it had. Without one it
 * covers the whole day, up to now.
 */
export function pickDays(
  [start, end]: [string | null, string | null],
  previous: DateRange,
  now: Date,
): DateRange {
  if (!start) {
    return NO_RANGE;
  }
  return [
    clampToMinute(withTimeOf(start, previous[0], "00:00"), now),
    end && clampToMinute(withTimeOf(end, previous[1], "23:59"), now),
  ].map((date) => date || null) as DateRange;
}

/** Changes the time of one end, given as "HH:mm". An empty time changes nothing. */
export function pickTime(
  range: DateRange,
  index: 0 | 1,
  time: string,
  now: Date,
): DateRange {
  const date = range[index];
  if (!date || !time) {
    return range;
  }
  const changed = clampToMinute(
    dayjs(`${dayjs(date).format("YYYY-MM-DD")}T${time}`),
    now,
  );
  return index === 0 ? [changed, range[1]] : [range[0], changed];
}

/** Swaps the ends when the start is after the end. */
export function orderRange([start, end]: DateRange): DateRange {
  return start && end && start > end ? [end, start] : [start, end];
}

export function formatRange(
  [start, end]: DateRange,
  { ignoreYear, withTime }: { ignoreYear: boolean; withTime: boolean },
): string {
  if (!start) {
    return "";
  }
  const format = `MMM D${ignoreYear ? "" : ", 'YY"}${withTime ? " h:mm A" : ""}`;
  return `${dayjs(start).format(format)} – ${end ? dayjs(end).format(format) : "..."}`;
}
