import type { OutputCurve } from "@sproot/common/automation/OutputCurve";
import { describe, expect, it } from "vitest";
import {
  addPoint,
  defaultLevel,
  describeLevel,
  describeMinutes,
  peakOf,
  pointErrors,
  presetPoints,
  previewCurve,
  toCurve,
  toLevelValues,
  toOutputLevel,
  type CurvePointValues,
} from "../outputLevelForm";

const RAMP: OutputCurve = {
  input: "timeOfDay",
  points: [
    { time: "06:00", level: 0, transition: "linear" },
    { time: "16:00", level: 100, transition: "step" },
  ],
};
const LAMP = { value: null, curve: RAMP };

const point = (
  time: string,
  level: number | "",
  key = 0,
): CurvePointValues => ({ key, time, level, transition: "linear" });

const outputAt = (timeoutSeconds: number, isPwm: boolean, time: string) =>
  previewCurve(RAMP, isPwm, timeoutSeconds).find(
    ({ minutes }) => describeMinutes(minutes) === time,
  )?.output;

describe("outputLevelForm", () => {
  it("sends a fixed level or a curve, whichever is shown", () => {
    const values = toLevelValues(LAMP, true);
    expect(toOutputLevel(values)).toEqual({ curve: RAMP });
    expect(toOutputLevel({ ...values, kind: "fixed" })).toEqual({ value: 50 });
  });

  it("reads a fixed level of 0", () => {
    const values = toLevelValues({ value: 0, curve: null }, true);
    expect(toOutputLevel(values)).toEqual({ value: 0 });
  });

  it("sends nothing while a point is incomplete", () => {
    const points = [point("06:00", ""), point("12:00", 5)];
    expect(
      toOutputLevel({ ...defaultLevel(true), kind: "curve", points }),
    ).toBeNull();
  });

  it.each(["halfSine", "ramp", "softEdges"] as const)(
    "makes a valid curve from the %s preset, up to the given peak",
    (preset) => {
      const points = presetPoints(preset, 60);
      expect(toCurve(points)).not.toBeNull();
      expect(peakOf(points)).toBe(60);
    },
  );

  it("takes 100 as the peak of points without a level above 0", () => {
    expect(peakOf([point("06:00", ""), point("12:00", 0)])).toBe(100);
  });

  it("says what is wrong with each point", () => {
    expect(
      pointErrors([point("06:00", 0), point("06:00", ""), point("", 5)]),
    ).toEqual([
      { time: null, level: null },
      { time: "Already used", level: "Enter a level" },
      { time: "Enter a time", level: null },
    ]);
  });

  describe("addPoint", () => {
    it("adds a point on the curve in the middle of the longest gap", () => {
      const points = addPoint([point("04:00", 20, 1), point("20:00", 60, 2)]);
      expect(points).toMatchObject([
        { time: "04:00", key: 1 },
        { time: "12:00", level: 40, transition: "linear" },
        { time: "20:00", key: 2 },
      ]);
    });

    it("can add one past midnight, and sorts it first", () => {
      const points = addPoint([point("08:00", 0, 1), point("18:00", 70, 2)]);
      expect(points[0]).toMatchObject({ time: "01:00", level: 35 });
    });

    it("leaves incomplete points as they are", () => {
      const points = [point("", 0), point("18:00", 70)];
      expect(addPoint(points)).toBe(points);
    });
  });

  describe("previewCurve", () => {
    it("covers the day, with the output on the curve without a timeout", () => {
      const preview = previewCurve(RAMP, true, 0);
      expect(preview).toHaveLength(289);
      expect(preview.at(-1)).toEqual({ ...preview[0], minutes: 1440 });
      expect(preview.every(({ curve, output }) => curve === output)).toBe(true);
    });

    it("holds each value for the timeout", () => {
      expect(outputAt(3600, true, "6:55AM")).toBe(
        outputAt(3600, true, "6:10AM"),
      );
      expect(outputAt(3600, true, "7:10AM")).toBeGreaterThan(
        outputAt(3600, true, "6:55AM")!,
      );
    });

    it("turns a switched output on above 0, without the timeout holding it on", () => {
      expect(outputAt(0, false, "6:00AM")).toBe(0);
      expect(outputAt(0, false, "6:05AM")).toBe(100);

      const evening: OutputCurve = {
        input: "timeOfDay",
        points: [
          { time: "06:00", level: 10, transition: "linear" },
          { time: "18:00", level: 0, transition: "step" },
        ],
      };
      const atSix = previewCurve(evening, false, 3600).find(
        ({ minutes }) => minutes === 18 * 60,
      );
      expect(atSix?.output).toBe(0);
    });
  });

  it.each([
    ["Set level to 0%", { value: 0 }, true],
    ["Turn On", { value: 100 }, false],
    ["Turn Off", { value: 0 }, false],
    ["Follow a daily curve from 0% to 100%", LAMP, true],
    ["Turn on and off with a daily curve", LAMP, false],
  ])("describes %j", (text, action, isPwm) => {
    expect(describeLevel(action, isPwm)).toBe(text);
  });
});
