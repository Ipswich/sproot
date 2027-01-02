import { getDownsampleDays, getDownsampleMinutes } from "./queryTypes";

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/** The server counts buckets from this Monday. */
const ORIGIN_MS = Date.UTC(2000, 0, 3);

const offsetFormats = new Map<string, Intl.DateTimeFormat>();

/** What to add to a time to read its UTC fields as the time in the zone. */
function getOffset(time: number, timeZone: string): number {
  let format = offsetFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    offsetFormats.set(timeZone, format);
  }
  const fields: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const { type, value } of format.formatToParts(time)) {
    fields[type] = Number(value);
  }
  const { year, month, day, hour, minute, second } = fields;
  const wholeSecond = Math.floor(time / 1000) * 1000;
  return Date.UTC(year!, month! - 1, day, hour, minute, second) - wholeSecond;
}

/** Midnight UTC of the date that it is in the zone. */
function getDate(time: number, timeZone: string): number {
  return Math.floor((time + getOffset(time, timeZone)) / DAY_MS) * DAY_MS;
}

/** When a date starts in the zone: the first of two midnights, or the first moment after a skipped one. */
function getDateStart(date: number, timeZone: string): number {
  const starts = [-DAY_MS, DAY_MS]
    .map((nearby) => date - getOffset(date + nearby, timeZone))
    .sort((left, right) => left - right);
  return starts.find((start) => getDate(start, timeZone) >= date)!;
}

function floorFromOrigin(time: number, lengthMs: number): number {
  return ORIGIN_MS + Math.floor((time - ORIGIN_MS) / lengthMs) * lengthMs;
}

/** When the bucket that holds a time starts. Buckets of whole days follow the time zone, and others do not. */
export function getBucketStart(
  time: Date,
  downsample: string,
  timeZone: string,
): Date {
  const days = getDownsampleDays(downsample);
  if (days === null) {
    return new Date(
      floorFromOrigin(
        time.getTime(),
        getDownsampleMinutes(downsample) * 60_000,
      ),
    );
  }
  const date = getDate(time.getTime(), timeZone);
  return new Date(getDateStart(floorFromOrigin(date, days * DAY_MS), timeZone));
}

/** When the bucket that starts at a time ends, which a clock change can make an hour earlier or later. */
export function getBucketEnd(
  start: Date,
  downsample: string,
  timeZone: string,
): Date {
  const days = getDownsampleDays(downsample);
  if (days === null) {
    return new Date(
      start.getTime() + getDownsampleMinutes(downsample) * 60_000,
    );
  }
  const date = getDate(start.getTime(), timeZone);
  return new Date(getDateStart(date + days * DAY_MS, timeZone));
}

/** The start of the newest bucket that has ended. */
export function getLastCompleteBucket(
  now: Date,
  downsample: string,
  timeZone: string,
): Date {
  const current = getBucketStart(now, downsample, timeZone);
  return getBucketStart(new Date(current.getTime() - 1), downsample, timeZone);
}

/** Month and day of a time in the zone, such as "1/2". */
export function formatMonthAndDay(time: Date, timeZone: string): string {
  const date = new Date(getDate(time.getTime(), timeZone));
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
}

/** False in zones such as India's, where a day starts in the middle of an hour of UTC. */
export function startsDaysOnTheHour(timeZone: string, now: Date): boolean {
  return [0, 6].every(
    (month) =>
      getOffset(Date.UTC(now.getUTCFullYear(), month), timeZone) % HOUR_MS ===
      0,
  );
}
