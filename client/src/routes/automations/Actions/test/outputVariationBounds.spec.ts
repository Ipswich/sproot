import {
  applyOutputVariation,
  type OutputVariation,
} from "@sproot/common/automation/OutputVariation";
import { describe, expect, it } from "vitest";
import { outputVariationBounds } from "../outputVariationBounds";

const MIDNIGHT = new Date(2026, 4, 10).getTime();
const at = (minutes: number) => new Date(MIDNIGHT + minutes * 60 * 1000);
const levelsOver = (
  minutes: number,
  level: number,
  variation: OutputVariation,
  step = 1,
) =>
  Array.from({ length: minutes / step }, (_, index) =>
    applyOutputVariation(level, variation, at(index * step)),
  );

const DRIFT: OutputVariation = {
  seed: 7,
  drift: { amount: 10, everyMinutes: 30 },
};
const CLOUDS: OutputVariation = {
  seed: 7,
  events: { change: -60, everyMinutes: 60, minMinutes: 5, maxMinutes: 15 },
};

describe("outputVariationBounds", () => {
  const GUSTS: OutputVariation = {
    ...CLOUDS,
    events: { ...CLOUDS.events!, change: 40 },
  };

  it("is the level itself without a variation, or at 0", () => {
    expect(outputVariationBounds(37, null)).toEqual([37, 37]);
    expect(outputVariationBounds(0, { ...DRIFT, ...CLOUDS })).toEqual([0, 0]);
  });

  it("drifts both ways, by at most the level itself", () => {
    expect(outputVariationBounds(50, DRIFT)).toEqual([40, 60]);
    expect(outputVariationBounds(6, DRIFT)).toEqual([1, 12]);
    expect(outputVariationBounds(95, DRIFT)).toEqual([85, 100]);
  });

  it("only goes down for dips, and up for boosts", () => {
    expect(outputVariationBounds(50, CLOUDS)).toEqual([20, 50]);
    expect(outputVariationBounds(50, GUSTS)).toEqual([50, 70]);
    expect(outputVariationBounds(50, { ...CLOUDS, ...DRIFT })).toEqual([
      16, 60,
    ]);
  });

  it("contains every level that the variation leads to", () => {
    for (const variation of [DRIFT, CLOUDS, GUSTS, { ...DRIFT, ...CLOUDS }]) {
      for (const level of [1, 6, 50, 95]) {
        const [lowest, highest] = outputVariationBounds(level, variation);
        const levels = levelsOver(14400, level, variation);
        expect(Math.min(...levels)).toBeGreaterThanOrEqual(lowest);
        expect(Math.max(...levels)).toBeLessThanOrEqual(highest);
      }
    }
  });
});
