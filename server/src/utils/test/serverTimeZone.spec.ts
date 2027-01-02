import { assert } from "chai";
import { getServerTimeZone } from "../serverTimeZone";

describe("getServerTimeZone", () => {
  const originalTimeZone = process.env["TZ"];

  afterEach(() => {
    if (originalTimeZone === undefined) {
      delete process.env["TZ"];
    } else {
      process.env["TZ"] = originalTimeZone;
    }
  });

  for (const [value, expected] of [
    ["America/Los_Angeles", "America/Los_Angeles"],
    ["UTC", "UTC"],
    ["", "UTC"],
    ["Mars/Olympus", "UTC"],
  ] as const) {
    it(`names ${JSON.stringify(value)} ${expected}`, () => {
      process.env["TZ"] = value;
      assert.equal(getServerTimeZone(), expected);
    });
  }
});
