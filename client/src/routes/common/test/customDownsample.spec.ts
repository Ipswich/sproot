import { describe, expect, it } from "vitest";
import { isPresetDownsample, parseDownsample } from "../customDownsample";

describe("parseDownsample", () => {
  it.each([
    ["45 minutes", 45, "minutes"],
    ["1 hour", 1, "hours"],
    ["2d", 2, "days"],
    ["6h", 6, "hours"],
    [" 5M ", 5, "minutes"],
  ])("reads %j", (text, amount, unit) => {
    expect(parseDownsample(text)).toEqual({ amount, unit });
  });

  it.each(["auto", "", "soon", "3 months"])("has a default for %j", (text) => {
    expect(parseDownsample(text)).toEqual({ amount: 15, unit: "minutes" });
  });
});

describe("isPresetDownsample", () => {
  it("knows the resolutions that can be picked from the list", () => {
    expect(isPresetDownsample("auto")).toBe(true);
    expect(isPresetDownsample("15 minutes")).toBe(true);
    expect(isPresetDownsample("45 minutes")).toBe(false);
  });
});
