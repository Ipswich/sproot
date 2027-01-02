import { Units } from "@sproot/common/sensors/ReadingType";
import { describe, expect, it } from "vitest";
import {
  buildChartTimeline,
  convertTemperatureSeries,
  getChartIntervalMs,
  mergeDataIntoTimeline,
  scalePercentile,
} from "../chartDataTypes";

describe("chartDataTypes.ts", () => {
  it("converts a chart interval to milliseconds, with 0 meaning a week", () => {
    expect(getChartIntervalMs("24")).toBe(86_400_000);
    expect(getChartIntervalMs("0")).toBe(604_800_000);
  });

  it.each([
    [50, 0.5],
    [-10, 0],
    [150, 1],
  ])("scales the percentile %i to %f", (percentile, scaled) => {
    expect(scalePercentile(percentile)).toBe(scaled);
  });

  describe("buildChartTimeline", () => {
    it("includes every aligned bucket inside the range", () => {
      const timeline = buildChartTimeline(
        new Date("2026-01-01T12:02:00Z"),
        new Date("2026-01-01T12:15:00Z"),
        "5m",
        "UTC",
      );

      expect(timeline.map((point) => point.rawTimestamp)).toEqual([
        "2026-01-01T12:05:00.000Z",
        "2026-01-01T12:10:00.000Z",
        "2026-01-01T12:15:00.000Z",
      ]);
    });

    it("starts each day at the server's midnight, and ends it at the next", () => {
      const timeline = buildChartTimeline(
        new Date("2026-03-07T09:00:00Z"),
        new Date("2026-03-09T07:00:00Z"),
        "1d",
        "America/Los_Angeles",
      );

      expect(
        timeline.map((point) => [point.rawTimestamp, point.endTimestamp]),
      ).toEqual([
        ["2026-03-08T08:00:00.000Z", "2026-03-09T07:00:00.000Z"],
        ["2026-03-09T07:00:00.000Z", "2026-03-10T07:00:00.000Z"],
      ]);
    });

    it("is empty when no bucket falls inside the range", () => {
      expect(
        buildChartTimeline(
          new Date("2026-01-01T12:01:00Z"),
          new Date("2026-01-01T12:04:00Z"),
          "5m",
          "UTC",
        ),
      ).toEqual([]);
    });
  });

  describe("mergeDataIntoTimeline", () => {
    it("keeps timeline points without data, so gaps stay visible", () => {
      expect(
        mergeDataIntoTimeline(
          [{ name: "a" }, { name: "b" }, { name: "c" }],
          [
            { name: "a", Lamp: 1 },
            { name: "c", Lamp: 3 },
          ],
        ),
      ).toEqual([
        { name: "a", Lamp: 1 },
        { name: "b" },
        { name: "c", Lamp: 3 },
      ]);
    });

    it("returns the values when there is no timeline", () => {
      const values = [{ name: "a", Lamp: 1 }];
      expect(mergeDataIntoTimeline([], values)).toEqual(values);
    });
  });

  describe("convertTemperatureSeries", () => {
    const series = [{ name: "a", units: "", Greenhouse: 20, Outside: -40 }];

    it("converts every reading to Fahrenheit without changing the input", () => {
      expect(convertTemperatureSeries(series, true)).toEqual([
        { name: "a", units: "°F", Greenhouse: 68, Outside: -40 },
      ]);
      expect(series[0]?.Greenhouse).toBe(20);
    });

    it("only sets the units for Celsius", () => {
      expect(convertTemperatureSeries(series, false)).toEqual([
        { ...series[0], units: Units.temperature },
      ]);
    });
  });
});
