import type {
  CycleCurve,
  OutputCurve,
  SunCurve,
} from "@sproot/common/automation/OutputCurve";
import type { OutputRange } from "@sproot/common/automation/OutputRange";
import type { OutputVariation } from "@sproot/common/automation/OutputVariation";
import { describe, expect, it } from "vitest";
import {
  addPoint,
  cycleStart,
  describeDuration,
  defaultLevel,
  describeEventToday,
  describeLevel,
  describeMinutes,
  peakOf,
  pointErrors,
  presetPoints,
  previewCurve,
  rangeErrors,
  toClockPoint,
  toCurve,
  toEventPoint,
  toLevelValues,
  toOutputLevel,
  toRange,
  toVariation,
  variationErrors,
  flatCurve,
  isFasterThanTimeout,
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

const VARIATION: OutputVariation = {
  seed: 7,
  drift: { amount: 15, everyMinutes: 45 },
  events: { change: -60, everyMinutes: 90, minMinutes: 4, maxMinutes: 12 },
};

const point = (
  time: string,
  level: number | "",
  key = 0,
): CurvePointValues => ({
  key,
  time,
  offsetMinutes: "",
  level,
  transition: "linear",
});

const outputAt = (timeoutSeconds: number, isPwm: boolean, time: string) =>
  previewCurve(RAMP, { isPwm, timeoutSeconds }).find(
    ({ minutes }) => describeMinutes(minutes) === time,
  )?.output;

describe("outputLevelForm", () => {
  it("sends a fixed level or a curve, whichever is shown", () => {
    const values = toLevelValues(LAMP, true);
    expect(toOutputLevel(values, true)).toEqual({
      curve: RAMP,
      range: null,
      variation: null,
    });
    expect(toOutputLevel({ ...values, kind: "fixed" }, true)).toEqual({
      value: 50,
      range: null,
      variation: null,
    });
  });

  it("reads a fixed level of 0", () => {
    const values = toLevelValues({ value: 0, curve: null }, true);
    expect(toOutputLevel(values, true)).toEqual({
      value: 0,
      range: null,
      variation: null,
    });
  });

  it("sends nothing while a point is incomplete", () => {
    const points = [point("06:00", ""), point("12:00", 5)];
    expect(
      toOutputLevel({ ...defaultLevel(true), kind: "curve", points }, true),
    ).toBeNull();
  });

  it.each(["halfSine", "ramp", "softEdges", "daylight"] as const)(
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
      { time: null, offset: null, level: null },
      { time: "Already used", offset: null, level: "Enter a level" },
      { time: "Enter a time", offset: null, level: null },
    ]);
  });

  describe("sun", () => {
    const SUN: SunCurve = {
      input: "sun",
      latitude: 45,
      date: null,
      noon: "12:00",
      fullSun: "year",
    };

    it("sends a sun curve back as it was read", () => {
      const values = toLevelValues({ value: null, curve: SUN }, true);
      expect(toOutputLevel(values, true)).toEqual({
        curve: SUN,
        range: null,
        variation: null,
      });
      values.sun!.latitude = "-";
      expect(toOutputLevel(values, true)).toBeNull();
    });

    it("previews the sun of the given day", () => {
      const peakOn = (month: number) =>
        Math.max(
          ...previewCurve(SUN, {
            isPwm: true,
            now: new Date(2026, month, 21),
          }).map(({ output }) => output),
        );
      expect(peakOn(5)).toBe(100);
      expect(peakOn(11)).toBe(40);
    });

    it("describes where and when the sun is", () => {
      const level = { value: null, curve: SUN };
      expect(describeLevel(level, true)).toBe("Follow the sun at 45° north");
      expect(
        describeLevel(
          {
            value: null,
            curve: { ...SUN, latitude: -33.9, date: "06-21" },
            range: RANGE,
          },
          true,
        ),
      ).toBe("Follow the sun at 33.9° south on June 21, up to 60%");
      expect(
        describeLevel(
          { value: null, curve: { ...SUN, latitude: 0 }, range: THRESHOLD },
          false,
        ),
      ).toBe("Turn on while the sun at the equator is at 40% or more");
    });
  });

  describe("cycles", () => {
    const PULSE: CycleCurve = {
      input: "cycle",
      everySeconds: 420,
      points: [
        { atSeconds: 0, level: 80, transition: "step" },
        { atSeconds: 125, level: 20, transition: "step" },
      ],
    };

    it("sends a cycle back as it was read", () => {
      const values = toLevelValues({ value: null, curve: PULSE }, true);
      expect(toOutputLevel(values, true)).toEqual({
        curve: PULSE,
        range: null,
        variation: null,
      });
      values.cycle.everySeconds = 9;
      expect(toOutputLevel(values, true)).toBeNull();
    });

    it("previews three cycles, with the output's timeout", () => {
      const preview = previewCurve(PULSE, { isPwm: true, timeoutSeconds: 200 });
      const at = (seconds: number) =>
        preview.find(({ minutes }) => minutes * 60 === seconds);
      expect(preview.at(-1)!.minutes).toBe(21);
      expect(at(126)).toMatchObject({ curve: 20, output: 80 });
      expect(at(201)).toMatchObject({ curve: 20, output: 20 });
      expect(at(420)).toMatchObject({ curve: 80, output: 80 });
    });

    it("previews variation from the start of the current cycle", () => {
      const preview = (minutes: number) =>
        previewCurve(PULSE, {
          isPwm: true,
          variation: VARIATION,
          now: new Date(
            cycleStart(PULSE, new Date(2026, 4, 10)) + minutes * 60000,
          ),
        });
      expect(preview(6)).toEqual(preview(0));
      expect(preview(7)).not.toEqual(preview(0));
    });

    it("describes a cycle", () => {
      const level = { value: null, curve: PULSE };
      expect(describeLevel(level, true)).toBe(
        "Follow a 7 min cycle from 20% to 80%",
      );
      expect(describeLevel({ ...level, range: THRESHOLD }, false)).toBe(
        "Turn on while a 7 min cycle is at 40% or more",
      );
    });

    it.each([
      [0, "0"],
      [45, "45 sec"],
      [150, "2 min 30 sec"],
      [5400, "90 min"],
    ])("describes %i seconds as %s", (seconds, text) => {
      expect(describeDuration(seconds)).toBe(text);
    });
  });

  describe("variation", () => {
    const varied = { value: 50, range: RANGE, variation: VARIATION };

    it("sends a variation back as it was read", () => {
      expect(
        toOutputLevel(
          toLevelValues({ ...LAMP, ...varied, value: null }, true),
          true,
        ),
      ).toEqual({ curve: RAMP, range: RANGE, variation: VARIATION });
      expect(toOutputLevel(toLevelValues(varied, true), true)).toEqual(varied);
      const gusts = {
        seed: 7,
        events: { ...VARIATION.events!, change: 40 },
      };
      const values = toLevelValues({ value: 50, variation: gusts }, true);
      expect(toVariation(values.variation)).toEqual(gusts);
    });

    it("drops the range of a fixed level that stops varying", () => {
      const values = toLevelValues(varied, true);
      const { drift, events } = values.variation;
      values.variation = {
        ...values.variation,
        drift: { ...drift, isOn: false },
        events: { ...events, isOn: false },
      };
      expect(toOutputLevel(values, true)).toEqual({
        value: 50,
        range: null,
        variation: null,
      });
    });

    it("does not vary a switched output at a fixed level", () => {
      const level = { value: 100, variation: VARIATION };
      expect(toOutputLevel(toLevelValues(level, false), false)).toEqual({
        value: 100,
        range: null,
        variation: null,
      });
      expect(describeLevel(level, false)).toBe("Turn On");
    });

    it("says what is wrong with the fields that are on", () => {
      const { variation } = toLevelValues(varied, true);
      const { drift, events } = variation;
      const errorsOf = (changes: object) =>
        Object.entries(variationErrors({ ...variation, ...changes })).filter(
          ([, error]) => error != null,
        );
      const noDrift = { ...drift, amount: "" as const };

      expect(errorsOf({})).toEqual([]);
      expect(errorsOf({ drift: noDrift })).toEqual([
        ["driftAmount", "Enter an amount"],
      ]);
      expect(errorsOf({ drift: { ...noDrift, isOn: false } })).toEqual([]);
      expect(errorsOf({ events: { ...events, minMinutes: 13 } })).toEqual([
        [
          "eventMaxMinutes",
          "Must be equal or greater than the minimum duration",
        ],
      ]);
      expect(
        errorsOf({ events: { ...events, direction: "down", maxMinutes: 91 } }),
      ).toEqual([["eventMaxMinutes", "Must fit within the dip window"]]);
      expect(
        errorsOf({ events: { ...events, direction: "up", maxMinutes: 91 } }),
      ).toEqual([["eventMaxMinutes", "Must fit within the boost window"]]);
    });

    it("sends nothing while the variation is incomplete", () => {
      const values = toLevelValues(varied, true);
      values.variation.drift.everyMinutes = "";
      expect(toOutputLevel(values, true)).toBeNull();
      expect(toOutputLevel({ ...values, kind: "curve" }, true)).toBeNull();
    });

    it("previews a day of its own for each date, within the range", () => {
      const preview = (now: Date) =>
        previewCurve(flatCurve(50), {
          isPwm: true,
          variation: VARIATION,
          range: { ...RANGE, fit: "clamp", minimum: 30, maximum: 55 },
          now,
        });
      const first = preview(new Date(2026, 4, 10, 15));
      const outputs = first.map(({ output }) => output);

      expect(preview(new Date(2026, 4, 10, 3))).toEqual(first);
      expect(preview(new Date(2026, 4, 11))).not.toEqual(first);
      expect(first.every(({ curve }) => curve === 50)).toBe(true);
      expect(Math.min(...outputs)).toBe(30);
      expect(Math.max(...outputs)).toBe(55);
    });

    it("mentions the variation in the description", () => {
      expect(describeLevel({ value: 50, variation: VARIATION }, true)).toBe(
        "Set level to 50%, with random variation",
      );
      expect(describeLevel({ ...LAMP, variation: VARIATION }, false)).toBe(
        "Turn on and off with a daily curve, with random variation",
      );
    });

    it("compares the shortest change with the automation timeout", () => {
      expect(isFasterThanTimeout(VARIATION, 240)).toBe(false);
      expect(isFasterThanTimeout(VARIATION, 241)).toBe(true);
      const driftOnly = { seed: 7, drift: VARIATION.drift! };
      expect(isFasterThanTimeout(driftOnly, 241)).toBe(false);
    });
  });

  describe("solar and lunar points", () => {
    const hours = (count: number) => count * 3600;
    const TODAY = {
      sunrise: hours(8),
      solarNoon: hours(12.5),
      sunset: hours(17),
      moonrise: null,
    };
    const SOLAR: OutputCurve = {
      input: "timeOfDay",
      points: [
        {
          time: "sunrise",
          offsetSeconds: -1800,
          level: 0,
          transition: "linear",
        },
        { time: "solarNoon", level: 80, transition: "linear" },
        { time: "20:00", level: 0, transition: "step" },
      ],
    };

    it("sends events and offsets back as they were read", () => {
      const values = toLevelValues({ value: null, curve: SOLAR }, true);
      expect(values.points[0]).toMatchObject({ offsetMinutes: -30 });
      expect(toOutputLevel(values, true)).toEqual({
        curve: SOLAR,
        range: null,
        variation: null,
      });
    });

    it("tells the same event with another offset apart", () => {
      const sunset = point("sunset", 0);
      const errors = pointErrors([
        sunset,
        { ...sunset, offsetMinutes: 30 },
        { ...sunset, offsetMinutes: 0 },
        { ...sunset, offsetMinutes: 721 },
      ]);
      expect(errors.map(({ time }) => time)).toEqual([
        null,
        null,
        "Already used",
        null,
      ]);
      expect(errors[3]?.offset).toBe("Up to 720 min");
    });

    it.each([
      ["07:10", "sunrise"],
      ["12:00", "solarNoon"],
      ["23:00", "sunset"],
      ["", "sunrise"],
    ])("turns %j into %s and back into its time", (time, event) => {
      const eventPoint = toEventPoint(point(time, 5), TODAY);
      expect(eventPoint).toMatchObject({ time: event, level: 5 });
      const clock = { sunrise: "08:00", solarNoon: "12:30", sunset: "17:00" };
      expect(toClockPoint(eventPoint, TODAY).time).toBe(
        clock[event as keyof typeof clock],
      );
    });

    it("leaves the time empty for an event that does not happen", () => {
      expect(toClockPoint(point("moonrise", 5), TODAY).time).toBe("");
    });

    it("says when an event is today", () => {
      const late = { ...point("sunset", 0), offsetMinutes: 90 };
      expect(describeEventToday(late, TODAY)).toEqual({
        text: "Today at 6:30PM",
        isSkipped: false,
      });
      expect(describeEventToday(point("moonrise", 0), TODAY)).toEqual({
        text: "Left out today: it does not happen",
        isSkipped: true,
      });
      expect(describeEventToday(late, null)?.isSkipped).toBe(true);
      expect(describeEventToday(point("06:00", 0), TODAY)).toBeNull();
    });

    it("adds a point between events, in today's order", () => {
      const points = addPoint(
        [point("sunset", 60, 1), point("sunrise", 20, 2)],
        { ...TODAY, sunrise: hours(3) },
      );
      expect(points).toMatchObject([
        { key: 2 },
        { time: "10:00", level: 40 },
        { key: 1 },
      ]);
    });

    it("can add a point when no other one happens today", () => {
      const points = addPoint([point("moonrise", 60), point("moonset", 20)]);
      expect(points[0]).toMatchObject({ time: "12:00", level: 0 });
    });

    it("previews today's event times", () => {
      const levelAt = (eventTimes: object, minutes: number) =>
        previewCurve(SOLAR, { isPwm: true, eventTimes }).find(
          (entry) => entry.minutes === minutes,
        )?.output;
      expect(levelAt(TODAY, 750)).toBe(80);
      expect(levelAt({ ...TODAY, solarNoon: hours(13.5) }, 810)).toBe(80);
    });
  });

  describe("range", () => {
    it.each([
      [RANGE, true],
      [THRESHOLD, false],
    ])("sends %j back as it was read", (range, isPwm) => {
      const values = toLevelValues({ ...LAMP, range }, isPwm);
      expect(toOutputLevel(values, isPwm)).toEqual({
        curve: RAMP,
        range,
        variation: null,
      });
    });

    it("sends none when it limits nothing", () => {
      const range = { ...RANGE, isOn: true, minimum: 0, maximum: 100 };
      expect(toRange(range, true)).toBeNull();
      expect(
        toRange({ ...THRESHOLD, isOn: true, minimum: 1 }, false),
      ).toBeNull();
    });

    it("ignores limits that are off, even when they are wrong", () => {
      const range = { ...RANGE, isOn: false, maximum: "" as const };
      expect(rangeErrors(range)).toEqual({ minimum: null, maximum: null });
      expect(
        toOutputLevel({ ...toLevelValues(LAMP, true), range }, true),
      ).toEqual({ curve: RAMP, range: null, variation: null });
    });

    it("has the limits on only for an action that has some", () => {
      expect(toLevelValues(LAMP, true).range.isOn).toBe(false);
      expect(toLevelValues({ ...LAMP, range: RANGE }, true).range.isOn).toBe(
        true,
      );
    });

    it("starts without a switching level for a range that was not one", () => {
      const values = toLevelValues({ ...LAMP, range: RANGE }, false);
      expect(toOutputLevel(values, false)).toEqual({
        curve: RAMP,
        range: null,
        variation: null,
      });
    });

    it("reads a fixed level as the level its range leaves", () => {
      const action = { value: 100, curve: null, range: RANGE };
      expect(toOutputLevel(toLevelValues(action, true), true)).toEqual({
        value: 60,
        range: null,
        variation: null,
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
      const range = { ...RANGE, isOn: true, ...changes };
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

    it("shows a switched output's random changes in its curve, where they cross the level that turns it on", () => {
      const preview = previewCurve(RAMP, {
        isPwm: false,
        range: THRESHOLD,
        variation: { seed: 7, drift: { amount: 20, everyMinutes: 30 } },
      });
      expect(preview.map(({ output }) => output > 0)).toEqual(
        preview.map(({ curve }) => curve >= THRESHOLD.minimum),
      );
      const switches = preview.filter(
        ({ output }, index) =>
          index > 0 && output !== preview[index - 1]!.output,
      );
      expect(switches.length).toBeGreaterThan(0);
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
