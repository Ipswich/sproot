import { assert } from "chai";
import { TimeConditionConfiguration } from "../../../../automation/conditions/TimeConditionConfiguration";
import {
  groupConditions,
  toDateRangeConditionResponse,
  toMonthConditionResponse,
  toOutputConditionResponse,
  toSensorConditionResponse,
  toTimeConditionResponse,
  toWeekdayConditionResponse,
} from "../toConditionResponse";

describe("toConditionResponse", () => {
  const common = { id: 1, automationId: 2, groupType: "allOf" } as const;
  const comparison = { operator: "greater", comparisonValue: 21.5, comparisonLookback: 5 } as const;
  const time: TimeConditionConfiguration = {
    ...common,
    startTime: "sunrise",
    startOffsetSeconds: 600,
    endTime: "sunset",
    endOffsetSeconds: -600,
    repeatInterval: 60,
    repeatDuration: 15,
    phaseAnchorType: "clock",
    phaseAnchorValue: "06:00",
  };
  const sensor = {
    ...common,
    ...comparison,
    sensorId: 3,
    sensorName: "Windowsill",
    readingType: "temperature",
  } as const;
  const output = {
    ...common,
    ...comparison,
    outputId: 4,
    outputName: "Fan",
    metric: "watts",
  } as const;
  const weekday = { ...common, weekdays: 127 };
  const month = { ...common, months: 4095 };
  const dateRange = { ...common, startMonth: 1, startDate: 2, endMonth: 3, endDate: 4 };
  const internal = { internal: true };

  for (const [type, response, expected] of [
    ["a sensor", toSensorConditionResponse({ ...sensor, ...internal }), sensor],
    ["an output", toOutputConditionResponse({ ...output, ...internal }), output],
    ["a time", toTimeConditionResponse({ ...time, ...internal }), time],
    ["a weekday", toWeekdayConditionResponse({ ...weekday, ...internal }), weekday],
    ["a month", toMonthConditionResponse({ ...month, ...internal }), month],
    ["a date range", toDateRangeConditionResponse({ ...dateRange, ...internal }), dateRange],
  ] as const) {
    it(`sends every setting of ${type} condition, and nothing else`, () => {
      assert.deepEqual<object>(response, expected);
    });
  }

  it("sends null for offsets that are not set", () => {
    const { startOffsetSeconds: _start, endOffsetSeconds: _end, ...withoutOffsets } = time;
    assert.deepEqual(toTimeConditionResponse(withoutOffsets), {
      ...withoutOffsets,
      startOffsetSeconds: null,
      endOffsetSeconds: null,
    });
  });

  it("groups conditions, and sends the groups without any as empty lists", () => {
    const first = { ...weekday, id: 1 };
    const second = { ...weekday, id: 2, groupType: "oneOf" as const };
    const third = { ...weekday, id: 3 };
    assert.deepEqual(groupConditions([first, second, third]), {
      allOf: [first, third],
      anyOf: [],
      oneOf: [second],
    });
  });
});
