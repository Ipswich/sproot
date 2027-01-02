import { assert } from "chai";
import { applyOutputRange, OutputRange } from "../OutputRange";

const LEVELS = [0, 5, 50, 80, 100];

describe("OutputRange", () => {
  describe("applyOutputRange", () => {
    const range = (changes: Partial<OutputRange>): OutputRange => ({
      minimum: 10,
      maximum: 60,
      fit: "clamp",
      belowMinimum: "raise",
      ...changes,
    });

    const cases: [Partial<OutputRange>, number[]][] = [
      [{ fit: "clamp", belowMinimum: "raise" }, [0, 10, 50, 60, 60]],
      [{ fit: "clamp", belowMinimum: "off" }, [0, 0, 50, 60, 60]],
      [{ fit: "clamp", belowMinimum: "hold" }, [10, 10, 50, 60, 60]],
      [{ fit: "scale", belowMinimum: "raise" }, [0, 13, 35, 50, 60]],
      [{ fit: "scale", belowMinimum: "off" }, [0, 13, 35, 50, 60]],
      [{ fit: "scale", belowMinimum: "hold" }, [10, 13, 35, 50, 60]],
    ];
    for (const [changes, expected] of cases) {
      it(`fits levels with ${changes.fit} and ${changes.belowMinimum}`, () => {
        assert.deepEqual(
          LEVELS.map((level) => applyOutputRange(level, range(changes))),
          expected,
        );
      });
    }

    it("keeps a level that is exactly at the minimum", () => {
      assert.equal(applyOutputRange(10, range({ belowMinimum: "off" })), 10);
      assert.equal(applyOutputRange(9, range({ belowMinimum: "off" })), 0);
    });

    it("returns the level without a range", () => {
      assert.equal(applyOutputRange(37, null), 37);
      assert.equal(applyOutputRange(37, undefined), 37);
    });
  });
});
