import { assert } from "chai";
import {
  applyOutputVariation,
  OutputVariation,
  outputVariationBounds,
  parseOutputVariation,
} from "../OutputVariation";

const MIDNIGHT = new Date(2026, 4, 10).getTime();
const at = (minutes: number) => new Date(MIDNIGHT + minutes * 60 * 1000);
const levelsOver = (minutes: number, level: number, variation: OutputVariation, step = 1) =>
  Array.from({ length: minutes / step }, (_, index) =>
    applyOutputVariation(level, variation, at(index * step)),
  );

const DRIFT: OutputVariation = { seed: 7, drift: { amount: 10, everyMinutes: 30 } };
const CLOUDS: OutputVariation = {
  seed: 7,
  events: { change: -60, everyMinutes: 60, minMinutes: 5, maxMinutes: 15 },
};

describe("OutputVariation", () => {
  describe("outputVariationBounds", () => {
    const GUSTS: OutputVariation = { ...CLOUDS, events: { ...CLOUDS.events!, change: 40 } };

    it("is the level itself without a variation, or at 0", () => {
      assert.deepEqual(outputVariationBounds(37, null), [37, 37]);
      assert.deepEqual(outputVariationBounds(0, { ...DRIFT, ...CLOUDS }), [0, 0]);
    });

    it("drifts both ways, by at most the level itself", () => {
      assert.deepEqual(outputVariationBounds(50, DRIFT), [40, 60]);
      assert.deepEqual(outputVariationBounds(6, DRIFT), [1, 12]);
      assert.deepEqual(outputVariationBounds(95, DRIFT), [85, 100]);
    });

    it("only goes down for dips, and up for boosts", () => {
      assert.deepEqual(outputVariationBounds(50, CLOUDS), [20, 50]);
      assert.deepEqual(outputVariationBounds(50, GUSTS), [50, 70]);
      assert.deepEqual(outputVariationBounds(50, { ...CLOUDS, ...DRIFT }), [16, 60]);
    });

    it("contains every level that the variation leads to", () => {
      for (const variation of [DRIFT, CLOUDS, GUSTS, { ...DRIFT, ...CLOUDS }]) {
        for (const level of [1, 6, 50, 95]) {
          const [lowest, highest] = outputVariationBounds(level, variation);
          const levels = levelsOver(14400, level, variation);
          assert.isAtLeast(Math.min(...levels), lowest);
          assert.isAtMost(Math.max(...levels), highest);
        }
      }
    });
  });

  describe("applyOutputVariation", () => {
    it("leaves the level alone without a variation", () => {
      assert.equal(applyOutputVariation(37, null, at(0)), 37);
      assert.equal(applyOutputVariation(37, undefined, at(0)), 37);
    });

    it("gives the same level for the same seed and moment, and another for another seed", () => {
      const day = levelsOver(1440, 50, DRIFT);
      assert.deepEqual(levelsOver(1440, 50, DRIFT), day);
      assert.notDeepEqual(levelsOver(1440, 50, { ...DRIFT, seed: 8 }), day);
    });

    it("differs from one day to the next", () => {
      const twoDays = levelsOver(2880, 50, DRIFT);
      assert.notDeepEqual(twoDays.slice(0, 1440), twoDays.slice(1440));
    });

    it("drifts both ways within its amount, without jumps", () => {
      const levels = levelsOver(14400, 50, DRIFT);
      assert.isAtLeast(Math.min(...levels), 40);
      assert.isAtMost(Math.max(...levels), 60);
      assert.isBelow(Math.min(...levels), 43);
      assert.isAbove(Math.max(...levels), 57);
      levels.slice(1).forEach((level, index) => {
        assert.isAtMost(Math.abs(level - levels[index]!), 2);
      });
    });

    it("averages out to the level", () => {
      const levels = levelsOver(144000, 50, DRIFT, 10);
      const average = levels.reduce((sum, level) => sum + level, 0) / levels.length;
      assert.closeTo(average, 50, 0.5);
    });

    it("has one event in each period, of the length and strength allowed", () => {
      for (let hour = 0; hour < 200; hour++) {
        const levels = Array.from({ length: 240 }, (_, index) =>
          applyOutputVariation(100, CLOUDS, at(hour * 60 + index / 4)),
        );
        const affected = levels.flatMap((level, index) => (level < 100 ? [index] : []));
        const length = affected.length / 4;
        assert.equal(affected.at(-1)! - affected[0]! + 1, affected.length, "one event");
        assert.isAtLeast(length, 4);
        assert.isAtMost(length, 15.25);
        assert.isAtLeast(Math.min(...levels), 40);
        assert.isAtMost(Math.min(...levels), 71);
      }
    });

    it("raises the level in events with a positive change, up to 100", () => {
      const gusts = { seed: 3, events: { ...CLOUDS.events!, change: 100 } };
      const levels = levelsOver(1440, 80, gusts);
      assert.equal(Math.min(...levels), 80);
      assert.equal(Math.max(...levels), 100);
    });

    it("never turns an output on or off", () => {
      const strong: OutputVariation = {
        seed: 1,
        drift: { amount: 100, everyMinutes: 5 },
        events: { change: -100, everyMinutes: 10, minMinutes: 5, maxMinutes: 10 },
      };
      assert.isTrue(levelsOver(1440, 0, strong).every((level) => level === 0));
      assert.isTrue(levelsOver(1440, 5, strong).every((level) => level >= 1 && level <= 10));
    });
  });

  describe("parseOutputVariation", () => {
    it("keeps a valid variation and drops unknown fields", () => {
      const variation = { ...DRIFT, ...CLOUDS };
      assert.deepEqual(parseOutputVariation({ ...variation, extra: 1 }), { variation, errors: [] });
      assert.deepEqual(parseOutputVariation({ ...DRIFT, events: null }).variation, DRIFT);
    });

    it("picks a seed when there is none", () => {
      const { variation } = parseOutputVariation({ drift: DRIFT.drift });
      assert.isTrue(Number.isInteger(variation?.seed));
      assert.isNotNull(parseOutputVariation(variation).variation);
    });

    const events = CLOUDS.events!;
    const invalid: [unknown, string[]][] = [
      [5, ["Variation must be an object."]],
      [{ seed: 1 }, ["Variation needs drift, events or both."]],
      [
        { seed: 1.5, drift: DRIFT.drift },
        ["Variation seed must be a whole number from 0 to 2147483647."],
      ],
      [{ drift: 5 }, ["Variation drift must be an object."]],
      [{ events: [] }, ["Variation events must be an object."]],
      [
        { drift: { amount: 0, everyMinutes: 1441 } },
        [
          "Variation drift amount must be a whole number from 1 to 100.",
          "Variation drift everyMinutes must be a whole number from 1 to 1440.",
        ],
      ],
      [{ events: { ...events, change: 0 } }, ["Variation events change cannot be 0."]],
      [
        { events: { ...events, change: -101, minMinutes: "5" } },
        [
          "Variation events change must be a whole number from -100 to 100.",
          "Variation events minMinutes must be a whole number from 1 to 1440.",
        ],
      ],
      [
        { events: { ...events, minMinutes: 20 } },
        ["Variation events minMinutes cannot be above maxMinutes."],
      ],
      [
        { events: { ...events, maxMinutes: 61 } },
        ["Variation events maxMinutes cannot be above everyMinutes."],
      ],
    ];
    for (const [value, errors] of invalid) {
      it(`rejects ${JSON.stringify(value)}`, () => {
        assert.deepEqual(parseOutputVariation(value), { variation: null, errors });
      });
    }
  });
});
