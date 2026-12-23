import { assert } from "chai";
import {
  isDynamicTimePoint,
  toAstronomicalReferenceDate,
  toSecondsOfDay,
} from "../TimeConditionTimePoints";

describe("TimeConditionTimePoints", () => {
  it("recognises events, and nothing else", () => {
    assert.isTrue(isDynamicTimePoint("solarNoon"));
    for (const value of ["", "06:00", "toString", "constructor"]) {
      assert.isFalse(isDynamicTimePoint(value), value);
    }
  });

  it("gives noon UTC of the local day, early and late in it", () => {
    for (const hours of [0, 23]) {
      assert.equal(
        toAstronomicalReferenceDate(new Date(2026, 11, 22, hours, 30)).toISOString(),
        "2026-12-22T12:00:00.000Z",
      );
    }
  });

  it("counts seconds from local midnight", () => {
    assert.equal(toSecondsOfDay(new Date(2026, 4, 10, 6, 30, 15, 500)), 6.5 * 3600 + 15.5);
  });
});
