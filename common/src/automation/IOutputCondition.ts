import { ConditionGroupType, OutputConditionMetric } from "./ConditionTypes";

interface IOutputCondition {
  id: number;
  groupType: ConditionGroupType;
  outputId: number;
  metric: OutputConditionMetric;
  operator: string;
  comparisonValue: number;
  comparisonLookback: number | null;
}

export type { IOutputCondition };
