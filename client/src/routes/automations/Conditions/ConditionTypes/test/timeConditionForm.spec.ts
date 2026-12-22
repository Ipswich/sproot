import { describe, expect, it } from "vitest";
import {
  INITIAL_VALUES,
  type TimeConditionValues,
  toTimeConditionRequest,
  validateTimeCondition,
} from "../timeConditionForm";
import type { TimeExpression } from "../../../../common/timeExpression";

const clock = (value: string): TimeExpression => ({
  mode: "clock",
  value,
  offsetMinutes: "",
});
const event = (
  value: string,
  offsetMinutes: number | "" = "",
): TimeExpression => ({ mode: "dynamic", value, offsetMinutes });

/** Every field filled in, so a test sees which of them the chosen options use. */
const FILLED_IN: TimeConditionValues = {
  windowType: "Between",
  start: event("sunrise", 15),
  end: event("sunset", -30),
  repeatMode: "Periodic",
  repeatInterval: 60,
  repeatDuration: 5,
  anchorType: "window",
  clockAnchor: clock("06:00"),
  fixedAnchor: "2026-08-01T12:00",
};

const NO_REPEAT = {
  repeatInterval: null,
  repeatDuration: null,
  phaseAnchorType: null,
  phaseAnchorValue: null,
};

function errorsIn(values: Partial<TimeConditionValues>): string[] {
  return Object.entries(validateTimeCondition({ ...FILLED_IN, ...values }))
    .filter(([, error]) => error !== null)
    .map(([field]) => field);
}

describe("toTimeConditionRequest", () => {
  it("sends both ends of a window, with offsets in seconds", () => {
    expect(toTimeConditionRequest(FILLED_IN)).toEqual({
      startTime: "sunrise",
      startOffsetSeconds: 900,
      endTime: "sunset",
      endOffsetSeconds: -1800,
      repeatInterval: 60,
      repeatDuration: 5,
      phaseAnchorType: "window",
      phaseAnchorValue: null,
    });
  });

  it("sends only the start when it runs once", () => {
    expect(
      toTimeConditionRequest({ ...FILLED_IN, windowType: "Once" }),
    ).toEqual({
      startTime: "sunrise",
      startOffsetSeconds: 900,
      endTime: null,
      endOffsetSeconds: null,
      ...NO_REPEAT,
    });
  });

  it("sends no times when it always runs", () => {
    expect(
      toTimeConditionRequest({
        ...FILLED_IN,
        windowType: "Always",
        repeatMode: "Continuous",
      }),
    ).toEqual({
      startTime: null,
      startOffsetSeconds: null,
      endTime: null,
      endOffsetSeconds: null,
      ...NO_REPEAT,
    });
  });

  it.each([
    ["clock", "06:00"],
    ["fixed", "2026-08-01T12:00"],
    ["window", null],
  ] as const)("sends the value of the %s anchor", (anchorType, value) => {
    expect(toTimeConditionRequest({ ...FILLED_IN, anchorType })).toMatchObject({
      phaseAnchorType: anchorType,
      phaseAnchorValue: value,
    });
  });

  it.each([clock("08:00"), event("sunrise"), event("sunrise", 0)])(
    "sends no offset for %j",
    (start) => {
      expect(
        toTimeConditionRequest({ ...FILLED_IN, start }).startOffsetSeconds,
      ).toBeNull();
    },
  );
});

describe("validateTimeCondition", () => {
  it("accepts a form that is filled in", () => {
    expect(errorsIn({})).toEqual([]);
  });

  it("requires only the times that the window uses", () => {
    const empty = { ...INITIAL_VALUES };
    expect(errorsIn({ ...empty, windowType: "Between" })).toEqual([
      "start",
      "end",
    ]);
    expect(errorsIn({ ...empty, windowType: "Once" })).toEqual(["start"]);
    expect(errorsIn({ ...empty, windowType: "Always" })).toEqual([]);
  });

  it.each(["8:00", "24:00", "12:60", "teatime"])(
    "refuses %j as a time",
    (time) => {
      expect(errorsIn({ start: clock(time) })).toEqual(["start"]);
    },
  );

  it.each([
    [{ repeatInterval: "" }, ["repeatInterval"]],
    [{ repeatInterval: 1.5, repeatDuration: 1 }, ["repeatInterval"]],
    [{ repeatDuration: 0 }, ["repeatDuration"]],
    [{ repeatDuration: 60 }, ["repeatDuration"]],
    [{ repeatDuration: 59 }, []],
  ] as [Partial<TimeConditionValues>, string[]][])(
    "checks the repeat %j",
    (values, fields) => {
      expect(errorsIn(values)).toEqual(fields);
    },
  );

  it("ignores the repeat fields when it does not repeat", () => {
    const unusable = { repeatInterval: "", repeatDuration: "" } as const;
    expect(errorsIn({ ...unusable, repeatMode: "Continuous" })).toEqual([]);
    expect(errorsIn({ ...unusable, windowType: "Once" })).toEqual([]);
  });

  it("checks only the chosen anchor", () => {
    const empty = { clockAnchor: clock(""), fixedAnchor: "" };
    expect(errorsIn({ ...empty, anchorType: "window" })).toEqual([]);
    expect(errorsIn({ ...empty, anchorType: "clock" })).toEqual([
      "clockAnchor",
    ]);
    expect(errorsIn({ ...empty, anchorType: "fixed" })).toEqual([
      "fixedAnchor",
    ]);
  });
});
