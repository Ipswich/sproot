import {
  ConditionGroupType,
  ConditionOperator,
  OutputConditionMetric,
} from "../automation/ConditionTypes";

type SDBOutputCondition = {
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

export type { SDBOutputCondition };
