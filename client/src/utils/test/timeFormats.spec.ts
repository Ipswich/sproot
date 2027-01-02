import { describe, expect, it } from "vitest";
import { formatMilitaryTime } from "../timeFormats";

describe("formatMilitaryTime", () => {
  it("should format time correctly", () => {
    expect(formatMilitaryTime("00:00")).toBe("12:00AM");
    expect(formatMilitaryTime("01:30")).toBe("1:30AM");
    expect(formatMilitaryTime("12:00")).toBe("12:00PM");
    expect(formatMilitaryTime("13:15")).toBe("1:15PM");
    expect(formatMilitaryTime("23:45")).toBe("11:45PM");
  });

  it("should return undefined for null or undefined input", () => {
    expect(formatMilitaryTime(null)).toBeUndefined();
    expect(formatMilitaryTime(undefined)).toBeUndefined();
  });

  it("should return the original string if it doesn't match the expected format", () => {
    expect(formatMilitaryTime("invalid")).toBe("invalid");
    expect(formatMilitaryTime("2:00")).toBe("2:00");
    expect(formatMilitaryTime("25:00")).toBe("25:00");
    expect(formatMilitaryTime("10:60")).toBe("10:60");
  });
});
