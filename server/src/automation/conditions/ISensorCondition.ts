import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { ConditionGroupType, ConditionOperator } from "./ConditionTypes";

interface ISensorCondition {
  id: number;
  groupType: ConditionGroupType;
  sensorId: number;
  readingType: ReadingType;
  operator: ConditionOperator;
  comparisonValue: number;
  comparisonLookback: number | null;
}

export type { ISensorCondition };
