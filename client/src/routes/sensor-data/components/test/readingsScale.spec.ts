import { describe, expect, it } from "vitest";
import { getReadingsTicks } from "../readingsScale";

describe("getReadingsTicks", () => {
  it.each([
    [10.342, 24.827],
    [39.273, 61.441],
    [16, 30],
    [-5, 5],
    [1012.1, 1012.4],
    [0, 100],
  ])("puts the limits clear of readings from %d to %d", (min, max) => {
    const ticks = getReadingsTicks(min, max);
    const margin = (max - min) * 0.05;

    expect(ticks[0]).toBeLessThanOrEqual(min - margin + 1e-9);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(max + margin - 1e-9);
  });

  it("spaces the ticks evenly", () => {
    const ticks = getReadingsTicks(10.342, 24.827);
    const steps = ticks.slice(1).map((tick, index) => tick - ticks[index]!);

    expect(ticks).toHaveLength(5);
    for (const step of steps) {
      expect(step).toBeCloseTo(steps[0]!);
    }
  });

  it.each([0, 20, -4])(
    "leaves room around readings that are all %d",
    (value) => {
      const ticks = getReadingsTicks(value, value);

      expect(ticks[0]).toBeLessThan(value);
      expect(ticks.at(-1)).toBeGreaterThan(value);
    },
  );
});
