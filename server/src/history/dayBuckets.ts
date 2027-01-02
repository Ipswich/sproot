const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/** TimescaleDB counts buckets from this Monday, in days since 1970. */
const ORIGIN_DAY = Date.UTC(2000, 0, 3) / DAY_MS;

/** Days in the server's time zone, which are 23 or 25 hours long when the clocks change. */
export interface DayBuckets {
  /** When each bucket starts, oldest first. */
  starts: Date[];
  /** When the newest bucket ends. */
  end: Date;
}

/** Reads an interval of whole days, such as "1 day" or "7d". Returns null for any other. */
export function parseDayCount(interval: string): number | null {
  const [, count] = /^\s*([1-9]\d{0,4})\s*d(?:ays?)?\s*$/i.exec(interval) ?? [];
  return count === undefined ? null : Number(count);
}

/** Midnight, or the first moment of a day whose midnight the clocks skip. */
function startOfDay(time: Date, daysLater = 0): Date {
  return new Date(time.getFullYear(), time.getMonth(), time.getDate() + daysLater);
}

function startOfBucket(time: Date, dayCount: number): Date {
  const day = Date.UTC(time.getFullYear(), time.getMonth(), time.getDate()) / DAY_MS;
  const daysSinceOrigin = day - ORIGIN_DAY;
  return startOfDay(time, Math.floor(daysSinceOrigin / dayCount) * dayCount - daysSinceOrigin);
}

/** The buckets that hold the times from `start` to `end`. Nothing is recorded before 1970 or in the future. */
export function getBucketsAround(
  start: Date,
  end: Date,
  dayCount: number,
  now = new Date(),
): DayBuckets {
  const latest = Math.min(end.getTime(), now.getTime() + DAY_MS);
  const starts = [startOfBucket(new Date(Math.max(start.getTime(), 0)), dayCount)];
  let next = startOfDay(starts[0]!, dayCount);
  while (next.getTime() <= latest) {
    starts.push(next);
    next = startOfDay(next, dayCount);
  }
  return { starts, end: next };
}

/** The days that start from `start` up to and including `end`, without today. Null when there are none. */
export function getEndedDays(start: Date, end: Date, now = new Date()): DayBuckets | null {
  const today = startOfDay(now);
  const around = getBucketsAround(start, end, 1, now);
  const starts = around.starts.filter((day) => day >= start && day <= end && day < today);
  const last = starts.at(-1);
  return last ? { starts, end: startOfDay(last, 1) } : null;
}

/** The days that end at or before a time, or null when there are none. */
export function keepDaysUntil({ starts, end }: DayBuckets, time: Date): DayBuckets | null {
  const ends = [...starts.slice(1), end].filter((dayEnd) => dayEnd <= time);
  const lastEnd = ends.at(-1);
  return lastEnd ? { starts: starts.slice(0, ends.length), end: lastEnd } : null;
}

/** False in zones such as India's, where hourly summaries span two days. */
export function startOnTheHour({ starts, end }: DayBuckets): boolean {
  return [...starts, end].every((time) => time.getTime() % HOUR_MS === 0);
}
