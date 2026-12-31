import type { TimeCondition } from "@sproot/common/api/v2/Schemas";
import { describe, expect, it } from "vitest";
import {
  describeAnchor,
  describeDateRange,
  describeEventTimes,
  describeOffset,
  describeRepeat,
  describeTimeWindow,
  joinWithOr,
} from "../conditionText";
import type { SolarLunarTimesMap } from "../../../common/useSolarLunarTimes";

const TIMES = {
  sunrise: new Date(2026, 5, 1, 5, 30),
  sunset: new Date(2026, 5, 1, 20, 45),
  moonrise: null,
} as unknown as SolarLunarTimesMap;

function timeCondition(values: Partial<TimeCondition>): TimeCondition {
  return {
    id: 1,
    automationId: 1,
    groupType: "allOf",
    startTime: null,
    startOffsetSeconds: null,
    endTime: null,
    endOffsetSeconds: null,
    repeatInterval: null,
    repeatDuration: null,
    phaseAnchorType: null,
    phaseAnchorValue: null,
    ...values,
  };
}

describe("conditionText.ts", () => {
  it.each([
    [["a"], "a"],
    [["a", "b"], "a or b"],
    [["a", "b", "c"], "a, b, or c"],
  ])("joins %j as %j", (names, text) => {
    expect(joinWithOr(names)).toBe(text);
  });

  it.each([
    [null, ""],
    [0, ""],
    [1800, "30m after"],
    [-5400, "1h 30m before"],
    [3661, "1h 1m 1s after"],
  ])("describes an offset of %s seconds as %j", (seconds, text) => {
    expect(describeOffset(seconds)).toBe(text);
  });

  it.each<[Partial<TimeCondition>, string]>([
    [{}, "Always"],
    [{ startTime: "08:00" }, "At 8:00AM"],
    [{ startTime: "22:00", endTime: "06:30" }, "Between 10:00PM and 6:30AM"],
    [
      { startTime: "sunrise", startOffsetSeconds: -1800, endTime: "sunset" },
      "Between 30m before Sunrise and Sunset",
    ],
  ])("describes the window %j as %j", (values, text) => {
    expect(describeTimeWindow(timeCondition(values))).toBe(text);
  });

  describe("describeEventTimes", () => {
    it("moves today's events by their offsets", () => {
      const condition = timeCondition({
        startTime: "sunrise",
        startOffsetSeconds: -1800,
        endTime: "sunset",
        endOffsetSeconds: 900,
      });
      expect(describeEventTimes(condition, TIMES)).toBe("5:00AM and 9:00PM");
    });

    it("leaves out clock times", () => {
      const condition = timeCondition({
        startTime: "08:00",
        endTime: "sunset",
      });
      expect(describeEventTimes(condition, TIMES)).toBe("8:45PM");
    });

    it.each([
      ["the location is not set", "sunset", null],
      ["the event does not happen today", "moonrise", TIMES],
    ])("is empty when %s", (_, startTime, times) => {
      expect(
        describeEventTimes(timeCondition({ startTime }), times),
      ).toBeNull();
    });
  });

  it("describes a repeat", () => {
    expect(
      describeRepeat(timeCondition({ repeatInterval: 60, repeatDuration: 5 })),
    ).toBe("Every 60 min • Active first 5 mins");
    expect(describeRepeat(timeCondition({}))).toBeNull();
  });

  describe("describeAnchor", () => {
    it.each<[TimeCondition["phaseAnchorType"], string | null, string | null]>([
      ["epoch", null, "Global reference"],
      ["window", null, "Period anchor: Window start"],
      ["clock", "06:00", "Period anchor: Daily at 6:00AM"],
      ["clock", "sunset", "Period anchor: Sunset (8:45PM)"],
      ["clock", "moonrise", "Period anchor: Moonrise"],
      ["fixed", "2026-08-01T12:00", "Period anchor: Aug 1, 2026 at 12:00PM"],
      ["fixed", null, null],
      ["default", null, null],
    ])("describes the %s anchor %j as %j", (type, value, text) => {
      const condition = timeCondition({
        repeatInterval: 60,
        repeatDuration: 5,
        phaseAnchorType: type,
        phaseAnchorValue: value,
      });
      expect(describeAnchor(condition, TIMES)).toBe(text);
    });

    it("is empty for a condition that does not repeat", () => {
      const condition = timeCondition({ phaseAnchorType: "window" });
      expect(describeAnchor(condition, TIMES)).toBeNull();
    });
  });

  it("describes a range of one day as that day", () => {
    const day = { startMonth: 3, startDate: 1, endMonth: 3, endDate: 1 };
    expect(describeDateRange(day)).toBe("Date is March 1st");
    expect(describeDateRange({ ...day, endMonth: 4 })).toBe(
      "Date is between March 1st and April 1st",
    );
  });
});
