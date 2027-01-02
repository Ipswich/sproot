import {
  ConditionGroupType,
  DateRangeCondition,
  MonthCondition,
  OutputCondition,
  SensorCondition,
  TimeCondition,
  WeekdayCondition,
} from "@sproot/common/api/v2/Schemas";
import { SensorConditionConfiguration } from "../../../automation/conditions/SensorConditionConfiguration";
import { OutputConditionConfiguration } from "../../../automation/conditions/OutputConditionConfiguration";
import { TimeConditionConfiguration } from "../../../automation/conditions/TimeConditionConfiguration";
import { WeekdayConditionConfiguration } from "../../../automation/conditions/WeekdayConditionConfiguration";
import { MonthConditionConfiguration } from "../../../automation/conditions/MonthConditionConfiguration";
import { DateRangeConditionConfiguration } from "../../../automation/conditions/DateRangeConditionConfiguration";

/** The conditions of one type, by how each group combines them. */
export interface ConditionGroups<T> {
  allOf: T[];
  anyOf: T[];
  oneOf: T[];
}

export function groupConditions<T extends { groupType: ConditionGroupType }>(
  conditions: T[],
): ConditionGroups<T> {
  const inGroup = (group: ConditionGroupType) =>
    conditions.filter(({ groupType }) => groupType === group);
  return { allOf: inGroup("allOf"), anyOf: inGroup("anyOf"), oneOf: inGroup("oneOf") };
}

export function toSensorConditionResponse(
  condition: SensorConditionConfiguration,
): SensorCondition {
  return {
    id: condition.id,
    automationId: condition.automationId,
    groupType: condition.groupType,
    sensorId: condition.sensorId,
    sensorName: condition.sensorName,
    readingType: condition.readingType,
    operator: condition.operator,
    comparisonValue: condition.comparisonValue,
    comparisonLookback: condition.comparisonLookback,
  };
}

export function toOutputConditionResponse(
  condition: OutputConditionConfiguration,
): OutputCondition {
  return {
    id: condition.id,
    automationId: condition.automationId,
    groupType: condition.groupType,
    outputId: condition.outputId,
    outputName: condition.outputName,
    metric: condition.metric,
    operator: condition.operator,
    comparisonValue: condition.comparisonValue,
    comparisonLookback: condition.comparisonLookback,
  };
}

export function toTimeConditionResponse(condition: TimeConditionConfiguration): TimeCondition {
  return {
    id: condition.id,
    automationId: condition.automationId,
    groupType: condition.groupType,
    startTime: condition.startTime,
    startOffsetSeconds: condition.startOffsetSeconds ?? null,
    endTime: condition.endTime,
    endOffsetSeconds: condition.endOffsetSeconds ?? null,
    repeatInterval: condition.repeatInterval,
    repeatDuration: condition.repeatDuration,
    phaseAnchorType: condition.phaseAnchorType,
    phaseAnchorValue: condition.phaseAnchorValue,
  };
}

export function toWeekdayConditionResponse(
  condition: WeekdayConditionConfiguration,
): WeekdayCondition {
  return {
    id: condition.id,
    automationId: condition.automationId,
    groupType: condition.groupType,
    weekdays: condition.weekdays,
  };
}

export function toMonthConditionResponse(condition: MonthConditionConfiguration): MonthCondition {
  return {
    id: condition.id,
    automationId: condition.automationId,
    groupType: condition.groupType,
    months: condition.months,
  };
}

export function toDateRangeConditionResponse(
  condition: DateRangeConditionConfiguration,
): DateRangeCondition {
  return {
    id: condition.id,
    automationId: condition.automationId,
    groupType: condition.groupType,
    startMonth: condition.startMonth,
    startDate: condition.startDate,
    endMonth: condition.endMonth,
    endDate: condition.endDate,
  };
}
