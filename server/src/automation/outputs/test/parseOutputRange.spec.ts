import { assert } from "chai";
import { parseOutputRange } from "../parseOutputRange";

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
