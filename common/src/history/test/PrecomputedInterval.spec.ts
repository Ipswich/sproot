import { assert } from "chai";
import { isPrecomputedInterval } from "../PrecomputedInterval";

describe("isPrecomputedInterval", () => {
  it("accepts only the precomputed intervals", () => {
    for (const interval of ["5m", "1h", "1d"]) {
      assert.isTrue(isPrecomputedInterval(interval), interval);
    }
    for (const interval of ["15 minutes", "5 minutes", "", "toString", "length"]) {
      assert.isFalse(isPrecomputedInterval(interval), interval);
    }
  });
});
