import {
  ConditionEvaluation,
  ConditionEvaluations,
  EvaluatedCondition,
} from "@sproot/common/api/v2/Schemas";
import {
  IConditionEvaluation,
  IConditionEvaluations,
} from "@sproot/common/automation/IAutomationEventPayload";
import { IConditionProperties } from "@sproot/common/automation/IConditionProperties";

function toEvaluatedConditionResponse(condition: IConditionProperties): EvaluatedCondition {
  switch (condition.kind) {
    case "sensor":
      return {
        kind: condition.kind,
        id: condition.id,
        sensorId: condition.sensorId,
        readingType: condition.readingType,
        operator: condition.operator,
        comparisonValue: condition.comparisonValue,
        comparisonLookback: condition.comparisonLookback,
      };
    case "output":
      return {
        kind: condition.kind,
        id: condition.id,
        outputId: condition.outputId,
        metric: condition.metric ?? "value",
        operator: condition.operator,
        comparisonValue: condition.comparisonValue,
        comparisonLookback: condition.comparisonLookback,
      };
    case "time":
      return {
        kind: condition.kind,
        id: condition.id,
        startTime: condition.startTime ?? null,
        endTime: condition.endTime ?? null,
        repeatInterval: condition.repeatInterval ?? null,
        repeatDuration: condition.repeatDuration ?? null,
        phaseAnchorType: condition.phaseAnchorType ?? null,
        phaseAnchorValue: condition.phaseAnchorValue ?? null,
      };
    case "weekday":
      return { kind: condition.kind, id: condition.id, weekdays: condition.weekdays };
    case "month":
      return { kind: condition.kind, id: condition.id, months: condition.months };
    case "dateRange":
      return {
        kind: condition.kind,
        id: condition.id,
        startMonth: condition.startMonth,
        startDate: condition.startDate,
        endMonth: condition.endMonth,
        endDate: condition.endDate,
      };
  }
}

function toConditionEvaluationResponse(evaluation: IConditionEvaluation): ConditionEvaluation {
  return {
    condition: toEvaluatedConditionResponse(evaluation.condition),
    result: evaluation.result,
    observedValue: evaluation.observedValue,
    observedAt: evaluation.observedAt,
  };
}

export function toConditionEvaluationsResponse(
  evaluations: IConditionEvaluations,
): ConditionEvaluations {
  return {
    allOf: evaluations.allOf.map(toConditionEvaluationResponse),
    anyOf: evaluations.anyOf.map(toConditionEvaluationResponse),
    oneOf: evaluations.oneOf.map(toConditionEvaluationResponse),
  };
}
