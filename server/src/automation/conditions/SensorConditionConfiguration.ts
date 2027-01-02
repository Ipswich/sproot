import { ConditionGroupType, ConditionOperator } from "@sproot/common/automation/ConditionTypes";
import { ReadingType } from "@sproot/common/sensors/ReadingType";

export type SensorConditionConfiguration = {
  id: number;
  automationId: number;
  groupType: ConditionGroupType;
  operator: ConditionOperator;
  comparisonValue: number;
  comparisonLookback: number | null;
  sensorId: number;
  sensorName: string;
  readingType: ReadingType;
};
