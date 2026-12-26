import { describe, expect, it } from "vitest";
import { smoothSteps } from "../smoothSteps";

const smooth = (values: (number | undefined)[]) =>
  smoothSteps(
    values.map((Fan, index) => ({ name: String(index), Fan })),
    ["Fan"],
  ).map(({ Fan }) => Fan as number | undefined);

/** How much the slope of a line changes from point to point, which is what makes steps visible. */
const roughness = (values: number[]) =>
  values
    .slice(2)
    .reduce(
      (sum, value, index) =>
        sum + Math.abs(value - 2 * values[index + 1]! + values[index]!),
      0,
    );

describe("smoothSteps", () => {
  it.each([20, 60, 300])(
    "draws a slow wave without steps, within half a percent, when %i points wide",
    (width) => {
      const wave = Array.from(
        { length: width * 9 },
        (_, index) => 50 + 30 * Math.sin(index / width),
      );
      const recorded = wave.map(Math.round);
      const smoothed = smooth(recorded) as number[];
      expect(roughness(smoothed)).toBeLessThan(roughness(wave) * 1.5);
      smoothed.forEach((value, index) =>
        expect(Math.abs(value - recorded[index]!)).toBeLessThanOrEqual(0.5),
      );
    },
  );

  it("smooths a steady ramp of more than a percent at a time", () => {
    const wave = Array.from({ length: 30 }, (_, index) => 5 + 2.4 * index);
    expect(roughness(smooth(wave.map(Math.round)) as number[])).toBeLessThan(1);
  });

  it.each([
    ["a small change", [40, 40, 40, 42, 42, 42]],
    ["the averages around a change", [0, 0, 12, 30, 30, 30, 6, 0, 0]],
    ["short cycles", [0, 80, 100, 100, 20, 0, 0, 80, 100]],
  ])("keeps %s as it is", (_, values) => {
    expect(smooth(values)).toEqual(values);
  });

  it("keeps an output that switches on and off as it is", () => {
    const values = [0, 0, 0, 100, 100, 100, 100, 0, 0];
    expect(smooth(values)).toEqual(values);
  });

  it("keeps a level that does not change", () => {
    expect(smooth([40, 40, 40, 40])).toEqual([40, 40, 40, 40]);
  });

  it("does not smooth across a break", () => {
    expect(smooth([10, 10, undefined, 11, 11])).toEqual([
      10,
      10,
      undefined,
      11,
      11,
    ]);
  });

  it("leaves the recorded series unchanged", () => {
    const series = [
      { name: "a", Fan: 1 },
      { name: "b", Fan: 2 },
      { name: "c", Fan: 2 },
    ];
    smoothSteps(series, ["Fan"]);
    expect(series.map(({ Fan }) => Fan)).toEqual([1, 2, 2]);
  });
});
