import { assert } from "chai";
import { OutputVariation } from "@sproot/common/automation/OutputVariation";
import { parseOutputVariation } from "../parseOutputVariation";

const DRIFT: OutputVariation = { seed: 7, drift: { amount: 10, everyMinutes: 30 } };
const CLOUDS: OutputVariation = {
  seed: 7,
  events: { change: -60, everyMinutes: 60, minMinutes: 5, maxMinutes: 15 },
};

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
