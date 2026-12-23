import type { OutputCurve } from "@sproot/common/automation/OutputCurve";
import type { OutputRange } from "@sproot/common/automation/OutputRange";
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
  rangeErrors,
  toCurve,
  toLevelValues,
  toOutputLevel,
  toRange,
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

const RANGE: OutputRange = {
  minimum: 10,
  maximum: 60,
  fit: "scale",
  belowMinimum: "hold",
};
const THRESHOLD: OutputRange = {
  minimum: 40,
  maximum: 100,
  fit: "clamp",
  belowMinimum: "off",
};

const point = (
  time: string,
  level: number | "",
  key = 0,
): CurvePointValues => ({ key, time, level, transition: "linear" });

const outputAt = (timeoutSeconds: number, isPwm: boolean, time: string) =>
  previewCurve(RAMP, { isPwm, timeoutSeconds }).find(
    ({ minutes }) => describeMinutes(minutes) === time,
  )?.output;

describe("outputLevelForm", () => {
  it("sends a fixed level or a curve, whichever is shown", () => {
    const values = toLevelValues(LAMP, true);
    expect(toOutputLevel(values, true)).toEqual({ curve: RAMP, range: null });
    expect(toOutputLevel({ ...values, kind: "fixed" }, true)).toEqual({
      value: 50,
      range: null,
    });
  });

  it("reads a fixed level of 0", () => {
    const values = toLevelValues({ value: 0, curve: null }, true);
    expect(toOutputLevel(values, true)).toEqual({ value: 0, range: null });
  });

  it("sends nothing while a point is incomplete", () => {
    const points = [point("06:00", ""), point("12:00", 5)];
    expect(
      toOutputLevel({ ...defaultLevel(true), kind: "curve", points }, true),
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

  describe("range", () => {
    it.each([
      [RANGE, true],
      [THRESHOLD, false],
    ])("sends %j back as it was read", (range, isPwm) => {
      const values = toLevelValues({ ...LAMP, range }, isPwm);
      expect(toOutputLevel(values, isPwm)).toEqual({ curve: RAMP, range });
    });

    it("sends none when it limits nothing", () => {
      const range = { ...RANGE, minimum: 0, maximum: 100 };
      expect(toRange(range, true)).toBeNull();
      expect(toRange({ ...THRESHOLD, minimum: 1 }, false)).toBeNull();
    });

    it("starts without a switching level for a range that was not one", () => {
      const values = toLevelValues({ ...LAMP, range: RANGE }, false);
      expect(toOutputLevel(values, false)).toEqual({
        curve: RAMP,
        range: null,
      });
    });

    it("reads a fixed level as the level its range leaves", () => {
      const action = { value: 100, curve: null, range: RANGE };
      expect(toOutputLevel(toLevelValues(action, true), true)).toEqual({
        value: 60,
        range: null,
      });
    });

    it.each([
      [{ minimum: "" }, { minimum: "Enter a level", maximum: null }],
      [{ maximum: "" }, { minimum: null, maximum: "Enter a level" }],
      [
        { maximum: 9 },
        { minimum: null, maximum: "Must be the minimum or more" },
      ],
      [{ maximum: 10 }, { minimum: null, maximum: null }],
    ] as const)("checks %j", (changes, errors) => {
      const range = { ...RANGE, ...changes };
      expect(rangeErrors(range)).toEqual(errors);
      const isValid = errors.minimum == null && errors.maximum == null;
      const level = toOutputLevel(
        { ...toLevelValues(LAMP, true), range },
        true,
      );
      expect(level != null).toBe(isValid);
    });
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
      const preview = previewCurve(RAMP, { isPwm: true });
      expect(preview).toHaveLength(289);
      expect(preview.at(-1)).toEqual({ ...preview[0], minutes: 1440 });
      expect(preview.every(({ curve, output }) => curve === output)).toBe(true);
    });

    it("keeps the output in the range, and the curve as it was drawn", () => {
      const preview = previewCurve(RAMP, { isPwm: true, range: RANGE });
      expect(preview.find(({ minutes }) => minutes === 16 * 60)).toEqual({
        minutes: 16 * 60,
        curve: 100,
        requested: 60,
        output: 60,
      });
      expect(Math.min(...preview.map(({ output }) => output))).toBe(10);
    });

    it("turns a switched output on at the range's minimum", () => {
      const preview = previewCurve(RAMP, { isPwm: false, range: THRESHOLD });
      const outputWhere = (minutes: number) =>
        preview.find((entry) => entry.minutes === minutes)?.output;
      expect(outputWhere(9 * 60 + 55)).toBe(0);
      expect(outputWhere(10 * 60)).toBe(100);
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
      const atSix = previewCurve(evening, {
        isPwm: false,
        timeoutSeconds: 3600,
      }).find(({ minutes }) => minutes === 18 * 60);
      expect(atSix?.output).toBe(0);
    });
  });

  it.each([
    ["Set level to 0%", { value: 0 }, true],
    ["Turn On", { value: 100 }, false],
    ["Turn Off", { value: 0 }, false],
    ["Follow a daily curve from 0% to 100%", LAMP, true],
    ["Turn on and off with a daily curve", LAMP, false],
    ["Follow a daily curve from 10% to 60%", { ...LAMP, range: RANGE }, true],
    [
      "Turn on while a daily curve is at 40% or more",
      { ...LAMP, range: THRESHOLD },
      false,
    ],
    ["Set level to 60%", { value: 100, range: RANGE }, true],
  ])("describes %j", (text, action, isPwm) => {
    expect(describeLevel(action, isPwm)).toBe(text);
  });
});
