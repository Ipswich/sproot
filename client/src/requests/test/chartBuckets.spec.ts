import { describe, expect, it } from "vitest";
import {
  formatMonthAndDay,
  getBucketEnd,
  getBucketStart,
  getLastCompleteBucket,
  startsDaysOnTheHour,
} from "../chartBuckets";

const LOS_ANGELES = "America/Los_Angeles";
const HOUR_MS = 60 * 60_000;

describe("getBucketStart", () => {
  it.each([
    ["5m", "2026-01-02T12:07:30Z", "2026-01-02T12:05:00.000Z"],
    ["6 hours", "2026-01-02T17:59:00Z", "2026-01-02T12:00:00.000Z"],
    ["15 hours", "2026-01-02T12:00:00Z", "2026-01-02T06:00:00.000Z"],
    ["1d", "2026-01-02T07:59:59Z", "2026-01-01T08:00:00.000Z"],
    ["1d", "2026-01-02T08:00:00Z", "2026-01-02T08:00:00.000Z"],
    ["7 days", "2026-06-10T12:00:00Z", "2026-06-08T07:00:00.000Z"],
  ])("finds the %s bucket of %s", (downsample, time, expected) => {
    expect(
      getBucketStart(new Date(time), downsample, LOS_ANGELES).toISOString(),
    ).toBe(expected);
  });
});

describe("days around a clock change", () => {
  // The server's tests have the same days.
  it.each([
    [LOS_ANGELES, "2026-03-07T08:00:00.000Z", [24, 23, 24]],
    [LOS_ANGELES, "2026-10-31T07:00:00.000Z", [24, 25, 24]],
    ["Australia/Lord_Howe", "2026-10-02T13:30:00.000Z", [24, 23.5, 24]],
    ["Atlantic/Azores", "2026-10-24T00:00:00.000Z", [24, 25, 24]],
    ["Africa/Cairo", "2026-04-22T22:00:00.000Z", [24, 23, 24]],
    ["Asia/Kolkata", "2026-10-26T18:30:00.000Z", [24, 24, 24]],
  ])("in %s from %s last %j hours", (timeZone, firstStart, hours) => {
    let start = new Date(firstStart);
    for (const length of hours) {
      const end = getBucketEnd(start, "1d", timeZone);
      expect((end.getTime() - start.getTime()) / HOUR_MS).toBe(length);
      for (const time of [start.getTime(), end.getTime() - 1]) {
        expect(getBucketStart(new Date(time), "1d", timeZone)).toEqual(start);
      }
      start = end;
    }
  });
});

it.each([
  ["5m", "2026-01-01T12:07:30Z", "2026-01-01T12:00:00.000Z"],
  ["5m", "2026-01-01T12:05:00Z", "2026-01-01T12:00:00.000Z"],
  ["1d", "2026-03-09T12:00:00Z", "2026-03-08T08:00:00.000Z"],
  ["1d", "2026-03-10T12:00:00Z", "2026-03-09T07:00:00.000Z"],
])(
  "finds the %s bucket before the current one at %s",
  (downsample, now, expected) => {
    expect(
      getLastCompleteBucket(
        new Date(now),
        downsample,
        LOS_ANGELES,
      ).toISOString(),
    ).toBe(expected);
  },
);

it("gives the date in the zone, whatever the device's", () => {
  const time = new Date("2026-01-02T05:30:00Z");
  expect(formatMonthAndDay(time, LOS_ANGELES)).toBe("1/1");
  expect(formatMonthAndDay(time, "Asia/Kolkata")).toBe("1/2");
});

it.each([
  [LOS_ANGELES, true],
  ["Asia/Kolkata", false],
  ["Australia/Lord_Howe", false],
])("says whether days start on the hour in %s: %s", (timeZone, expected) => {
  expect(startsDaysOnTheHour(timeZone, new Date("2026-06-01"))).toBe(expected);
});
