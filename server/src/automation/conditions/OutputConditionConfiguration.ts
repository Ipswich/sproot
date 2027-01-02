import { ConditionGroupType, ConditionOperator, OutputConditionMetric } from "./ConditionTypes";

export type OutputConditionConfiguration = {
  id: number;
  automationId: number;
  groupType: ConditionGroupType;
  metric: OutputConditionMetric;
  operator: ConditionOperator;
  comparisonValue: number;
  comparisonLookback: number | null;
  outputId: number;
  outputName: string;
};
