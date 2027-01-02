import { assert } from "chai";
import { IConditionEvaluation } from "../../../../automation/IAutomationEventPayload";
import { IConditionProperties } from "../../../../automation/conditions/IConditionProperties";
import { toConditionEvaluationsResponse } from "../toConditionEvaluationsResponse";

const CONDITIONS: IConditionProperties[] = [
  {
    kind: "sensor",
    id: 1,
    sensorId: 2,
    readingType: "temperature",
    operator: "less",
    comparisonValue: 2,
    comparisonLookback: 5,
  },
  {
    kind: "output",
    id: 2,
    outputId: 3,
    metric: "watts",
    operator: "greater",
    comparisonValue: 40,
    comparisonLookback: null,
  },
  {
    kind: "time",
    id: 3,
    startTime: "sunrise",
    startOffsetSeconds: -3600,
    endTime: "sunset",
    endOffsetSeconds: 1800,
    repeatInterval: 30,
    repeatDuration: 10,
    phaseAnchorType: "clock",
    phaseAnchorValue: "09:00",
  },
  { kind: "weekday", id: 4, weekdays: 62 },
  { kind: "month", id: 5, months: 7 },
  { kind: "dateRange", id: 6, startMonth: 3, startDate: 1, endMonth: 10, endDate: 31 },
];

function evaluationOf(condition: IConditionProperties): IConditionEvaluation {
  return {
    condition,
    result: true,
    observedValue: 1.5,
    observedAt: "2026-12-19T10:00:00.000Z",
  };
}

function convert(condition: IConditionProperties) {
  return toConditionEvaluationsResponse({
    allOf: [evaluationOf(condition)],
    anyOf: [],
    oneOf: [],
  }).allOf[0]!;
}

describe("toConditionEvaluationsResponse", () => {
  for (const condition of CONDITIONS) {
    it(`sends every property of a ${condition.kind} condition and nothing else`, () => {
      const row = { ...condition, internal: true };
      assert.deepEqual<object>(convert(row), evaluationOf(condition));
    });
  }

  it("keeps the groups apart", () => {
    const [first, second, third] = CONDITIONS.map(evaluationOf);
    const groups = { allOf: [first!], anyOf: [second!], oneOf: [third!] };
    assert.deepEqual<object>(toConditionEvaluationsResponse(groups), groups);
  });

  it("sends null for the times of a time condition that are not set", () => {
    assert.deepEqual(convert({ kind: "time", id: 3 }).condition, {
      kind: "time",
      id: 3,
      startTime: null,
      startOffsetSeconds: null,
      endTime: null,
      endOffsetSeconds: null,
      repeatInterval: null,
      repeatDuration: null,
      phaseAnchorType: null,
      phaseAnchorValue: null,
    });
  });

  it("sends null for the offsets of a time condition stored without them", () => {
    const { condition } = convert({ kind: "time", id: 3, startTime: "sunrise", endTime: "sunset" });
    assert.deepInclude(condition, {
      startTime: "sunrise",
      startOffsetSeconds: null,
      endTime: "sunset",
      endOffsetSeconds: null,
    });
  });

  it("sends the level as the metric of an output condition stored without one", () => {
    const { condition } = convert({
      kind: "output",
      id: 2,
      outputId: 3,
      operator: "greater",
      comparisonValue: 40,
      comparisonLookback: null,
    });
    assert.propertyVal(condition, "metric", "value");
  });
});
