import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIMIT,
  getChartIntervalHours,
  getDownsampleDays,
  getDownsampleMinutes,
  getQueryPointLimit,
  isOneMinuteDownsample,
  isUnitlessAggregate,
  MAX_LIMIT,
  resolveSelectedDownsample,
} from "../queryTypes";

const HOUR_MS = 60 * 60 * 1000;

describe("queryTypes.ts", () => {
  it.each([
    ["24", 24],
    ["72", 72],
    ["0", 168],
    ["not a number", 24],
  ])("reads the chart interval %j as %i hours", (interval, hours) => {
    expect(getChartIntervalHours(interval)).toBe(hours);
  });

  it.each([
    ["1m", 1],
    ["5m", 5],
    ["15 minutes", 15],
    ["1h", 60],
    ["6 hours", 360],
    ["1d", 1440],
    ["2 days", 2880],
    [" 10 Minutes ", 10],
  ])("reads the downsample %j as %i minutes", (downsample, minutes) => {
    expect(getDownsampleMinutes(downsample)).toBe(minutes);
  });

  it.each(["", "auto", "5 weeks", "-5m", "0 minutes", "0 days"])(
    "falls back to five minutes for the unknown downsample %j",
    (downsample) => {
      expect(getDownsampleMinutes(downsample)).toBe(5);
    },
  );

  it.each([
    ["1d", 1],
    ["7 days", 7],
    ["0 days", null],
    ["24 hours", null],
    ["auto", null],
  ])("reads the downsample %j as %j days", (downsample, days) => {
    expect(getDownsampleDays(downsample)).toBe(days);
  });

  describe("resolveSelectedDownsample", () => {
    it("keeps an explicit choice", () => {
      expect(resolveSelectedDownsample("1m", 1000 * HOUR_MS)).toBe("1m");
    });

    it.each([
      [72, "5m"],
      [73, "1h"],
      [168, "1h"],
      [169, "1d"],
    ])("picks for a range of %i hours: %s", (hours, expected) => {
      expect(resolveSelectedDownsample("auto", hours * HOUR_MS)).toBe(expected);
      expect(resolveSelectedDownsample(null, hours * HOUR_MS)).toBe(expected);
    });
  });

  describe("getQueryPointLimit", () => {
    it("covers both ends of the range", () => {
      expect(getQueryPointLimit(1000 * HOUR_MS, "1h")).toBe(1001);
    });

    it("stays between the default and maximum limits", () => {
      expect(getQueryPointLimit(HOUR_MS, "5m")).toBe(DEFAULT_LIMIT);
      expect(getQueryPointLimit(10000 * HOUR_MS, "1m")).toBe(MAX_LIMIT);
    });
  });

  it("treats only counts and sums as unitless", () => {
    expect(isUnitlessAggregate("count")).toBe(true);
    expect(isUnitlessAggregate("sum")).toBe(true);
    expect(isUnitlessAggregate("avg")).toBe(false);
  });

  it("recognises one minute in any spelling", () => {
    expect(isOneMinuteDownsample("1m")).toBe(true);
    expect(isOneMinuteDownsample("1 minute")).toBe(true);
    expect(isOneMinuteDownsample("5m")).toBe(false);
  });
});
