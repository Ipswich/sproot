import type { SensorCurve } from "@sproot/common/automation/OutputCurve";
import type { Sensor } from "@sproot/common/api/v2/Schemas";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convertFahrenheitToCelsius } from "@sproot/common/utility/DisplayFormats";
import * as conditionOptions from "../../Conditions/conditionOptions";
import {
  defaultLevel,
  describeLevel,
  toLevelValues,
  toOutputLevel,
} from "../outputLevelForm";
import {
  addSensorPoint,
  defaultSensor,
  previewSensorCurve,
  recentReading,
  sensorPointErrors,
  toSensorCurve,
  toSensorValues,
  withReadingType,
  withSensor,
} from "../sensorLevelForm";

const CURVE: SensorCurve = {
  input: "sensor",
  sensorId: 5,
  readingType: ReadingType.temperature,
  points: [
    { reading: 20, level: 0, transition: "linear" },
    { reading: 30, level: 100, transition: "linear" },
  ],
  fallbackLevel: 40,
};
const sensorWith = (changes: Partial<Sensor>) =>
  ({
    id: 5,
    lastReading: {},
    lastReadingTime: null,
    units: {},
    ...changes,
  }) as Sensor;

describe("sensorLevelForm", () => {
  let fahrenheit = false;
  beforeEach(() => {
    fahrenheit = false;
    vi.spyOn(conditionOptions, "usesFahrenheit").mockImplementation(
      () => fahrenheit,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it("sends a curve back as it was read", () => {
    const values = toLevelValues({ value: null, curve: CURVE }, true);
    expect(toOutputLevel(values, true)).toEqual({
      curve: CURVE,
      range: null,
      variation: null,
    });
    values.sensor!.fallbackLevel = "";
    expect(toOutputLevel(values, true)).toBeNull();
    expect(
      toOutputLevel({ ...defaultLevel(true), kind: "sensor" }, true),
    ).toBeNull();
  });

  it("shows and takes temperatures in the user's units", () => {
    fahrenheit = true;
    const values = toSensorValues(CURVE);
    expect(values.points.map(({ reading }) => reading)).toEqual([68, 86]);
    values.points[1]!.reading = "-";
    expect(toSensorCurve(values)).toBeNull();
    values.points[0]!.reading = 0;
    values.points[1]!.reading = 32;
    const [below, freezing] = toSensorCurve(values)!.points;
    expect(below!.reading).toBeCloseTo(-17.7778, 4);
    expect(freezing!.reading).toBe(0);
    values.points[0]!.reading = 68;
    values.points[1]!.reading = "77.";
    expect(toSensorCurve(values)?.points.map(({ reading }) => reading)).toEqual(
      [20, 25],
    );
    expect(describeLevel({ value: null, curve: CURVE }, true, "Bench")).toBe(
      "Follow the temperature of Bench, from 0% at 68°F to 100% at 86°F",
    );
  });

  it("does not change a Fahrenheit reading that is saved and opened again", () => {
    fahrenheit = true;
    const values = toSensorValues(CURVE);
    for (let tenths = -400; tenths <= 1990; tenths++) {
      const reading = tenths / 10;
      values.points[0]!.reading = reading;
      values.points[1]!.reading = 200;
      expect(toSensorValues(toSensorCurve(values)!).points[0]!.reading).toBe(
        reading,
      );
    }
  });

  it("shows a Fahrenheit reading that was saved rounded as it was entered", () => {
    fahrenheit = true;
    const opened = (reading: number) =>
      toSensorValues({
        ...CURVE,
        points: [{ ...CURVE.points[0]!, reading }, CURVE.points[1]!],
      }).points[0]!.reading;
    for (let tenths = -400; tenths <= 1990; tenths++) {
      const entered = tenths / 10;
      expect(opened(convertFahrenheitToCelsius(entered)!)).toBe(entered);
    }
    expect(opened(((84.999 - 32) * 5) / 9)).toBe(84.999);
    fahrenheit = false;
    expect(opened(29.444)).toBe(29.444);
  });

  it("describes a curve for a switched output", () => {
    const level = { value: null, curve: CURVE };
    expect(describeLevel(level, false, "Bench")).toBe(
      "Turn on and off with the temperature of Bench",
    );
    const range = {
      minimum: 40,
      maximum: 100,
      fit: "clamp",
      belowMinimum: "off",
    } as const;
    expect(describeLevel({ ...level, range }, false, "Bench")).toBe(
      "Turn on while the curve of the temperature of Bench is at 40% or more",
    );
  });

  it("keeps the points for a sensor that measures the same, and replaces them otherwise", () => {
    const values = toSensorValues(CURVE);
    const same = withSensor(
      values,
      sensorWith({ id: 6, units: { temperature: "°C" } }),
    );
    expect(same).toEqual({ ...values, sensorId: 6 });

    const other = withSensor(
      values,
      sensorWith({ id: 7, units: { voltage: "V" } }),
    );
    expect(other).toMatchObject({ sensorId: 7, readingType: "voltage" });
    expect(other.points.map(({ reading }) => reading)).toEqual([0, 3]);
    expect(withReadingType(values, ReadingType.temperature)).toBe(values);
  });

  it("starts from the first reading type of a sensor, or without one", () => {
    expect(
      defaultSensor(sensorWith({ units: { humidity: "%rH" } })),
    ).toMatchObject({
      sensorId: 5,
      readingType: "humidity",
    });
    expect(toSensorCurve(defaultSensor(undefined))).toBeNull();
  });

  it("adds a point on the curve in the widest gap", () => {
    const values = toSensorValues({
      ...CURVE,
      points: [{ reading: 18, level: 0, transition: "step" }, ...CURVE.points],
    });
    const { points } = addSensorPoint(values);
    expect(points.map(({ reading, level }) => [reading, level])).toEqual([
      [18, 0],
      [20, 0],
      [25, 50],
      [30, 100],
    ]);
    values.points[0]!.level = "";
    expect(addSensorPoint(values)).toBe(values);
  });

  it("names what is wrong with each point", () => {
    const { points } = toSensorValues(CURVE);
    points[0]!.reading = 30;
    points[1]!.level = "";
    expect(sensorPointErrors(points)).toEqual([
      { reading: null, level: null },
      { reading: "Already used", level: "Enter a level" },
    ]);
  });

  it("previews the level below, between and above the points", () => {
    const range = {
      minimum: 0,
      maximum: 60,
      fit: "clamp",
      belowMinimum: "raise",
    } as const;
    const preview = previewSensorCurve(CURVE, { isPwm: true, range });
    expect(preview[0]).toEqual({ reading: 19, curve: 0, output: 0 });
    expect(preview.find(({ reading }) => reading === 25)).toMatchObject({
      curve: 50,
      output: 50,
    });
    expect(preview.at(-1)).toMatchObject({ curve: 100, output: 60 });
    expect(previewSensorCurve(CURVE, { isPwm: false }).at(-1)!.output).toBe(
      100,
    );
  });

  it("previews how far random changes can move the level, within the range", () => {
    const variation = { seed: 7, drift: { amount: 20, everyMinutes: 30 } };
    const range = {
      minimum: 10,
      maximum: 60,
      fit: "clamp",
      belowMinimum: "hold",
    } as const;
    const bandAt25 = (options: object) =>
      previewSensorCurve(CURVE, { isPwm: true, ...options }).find(
        ({ reading }) => reading === 25,
      )!.band;
    expect(bandAt25({ variation })).toEqual([30, 70]);
    expect(bandAt25({ variation, range })).toEqual([30, 60]);
    expect(bandAt25({})).toBeUndefined();
    expect(bandAt25({ variation, isPwm: false })).toBeUndefined();
    expect(
      previewSensorCurve(CURVE, { isPwm: true, range, variation })[0]!.band,
    ).toEqual([10, 10]);
  });

  it("only uses a reading that is recent", () => {
    const now = new Date(2026, 4, 10, 12);
    const read = (minutesAgo: number, temperature?: string) =>
      recentReading(
        sensorWith({
          lastReading: temperature === undefined ? {} : { temperature },
          lastReadingTime: new Date(
            now.getTime() - minutesAgo * 60_000,
          ).toISOString(),
        }),
        ReadingType.temperature,
        now,
      );
    expect(read(5, "21.5")).toBe(21.5);
    expect(read(6, "21.5")).toBeNull();
    expect(read(0)).toBeNull();
    expect(recentReading(undefined, ReadingType.temperature, now)).toBeNull();
  });
});
