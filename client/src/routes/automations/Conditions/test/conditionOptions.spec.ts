import { describe, expect, it } from "vitest";
import {
  daysInMonth,
  formatOrdinal,
  holdTimeError,
  MONTHS,
  namesInBitmask,
  WEEKDAYS,
} from "../conditionOptions";

describe("conditionOptions.ts", () => {
  it("reads the names out of a bitmask in order", () => {
    expect(namesInBitmask(WEEKDAYS, 0)).toEqual([]);
    expect(namesInBitmask(WEEKDAYS, 0b1000001)).toEqual(["Sunday", "Saturday"]);
    expect(namesInBitmask(MONTHS, 4095)).toEqual(MONTHS);
  });

  it.each([
    [1, "1st"],
    [2, "2nd"],
    [3, "3rd"],
    [4, "4th"],
    [11, "11th"],
    [12, "12th"],
    [13, "13th"],
    [20, "20th"],
    [21, "21st"],
    [22, "22nd"],
    [23, "23rd"],
    [31, "31st"],
  ])("writes %i as %s", (day, ordinal) => {
    expect(formatOrdinal(day)).toBe(ordinal);
  });

  it("allows February 29th", () => {
    expect(daysInMonth(2)).toBe(29);
    expect(daysInMonth(4)).toBe(30);
    expect(daysInMonth(12)).toBe(31);
  });

  it("limits a hold time to a day", () => {
    expect(holdTimeError(0)).toBeNull();
    expect(holdTimeError(1440)).toBeNull();
    expect(holdTimeError(-1)).not.toBeNull();
    expect(holdTimeError(1441)).not.toBeNull();
  });
});
