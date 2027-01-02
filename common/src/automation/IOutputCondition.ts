import { ConditionGroupType, ConditionOperator, OutputConditionMetric } from "./ConditionTypes";

interface IOutputCondition {
  id: number;
  groupType: ConditionGroupType;
  outputId: number;
  metric: OutputConditionMetric;
  operator: ConditionOperator;
  comparisonValue: number;
  comparisonLookback: number | null;
}

export type { IOutputCondition };
