import { assert } from "chai";
import { applyOutputRange, OutputRange, parseOutputRange } from "../OutputRange";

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

  describe("parseOutputRange", () => {
    it("fills in defaults and drops unknown fields", () => {
      assert.deepEqual(parseOutputRange({ maximum: 60, extra: true }), {
        range: { minimum: 0, maximum: 60, fit: "clamp", belowMinimum: "hold" },
        errors: [],
      });
    });

    it("keeps every setting", () => {
      const range = { minimum: 10, maximum: 60, fit: "scale", belowMinimum: "raise" } as const;
      assert.deepEqual(parseOutputRange(range), { range, errors: [] });
    });

    const invalid: [unknown, string[]][] = [
      ["10-60", ["Range must be an object."]],
      [[], ["Range must be an object."]],
      [null, ["Range must be an object."]],
      [{ minimum: 61, maximum: 60 }, ["Range minimum cannot be above its maximum."]],
      [
        { minimum: -1, maximum: 60.5 },
        [
          "Range minimum must be a whole number from 0 to 100.",
          "Range maximum must be a whole number from 0 to 100.",
        ],
      ],
      [{ minimum: "10" }, ["Range minimum must be a whole number from 0 to 100."]],
      [
        { fit: "stretch", belowMinimum: "drop" },
        [
          "Range fit must be one of: clamp, scale.",
          "Range belowMinimum must be one of: raise, off, hold.",
        ],
      ],
    ];
    for (const [value, errors] of invalid) {
      it(`rejects ${JSON.stringify(value)}`, () => {
        assert.deepEqual(parseOutputRange(value), { range: null, errors });
      });
    }
  });
});
