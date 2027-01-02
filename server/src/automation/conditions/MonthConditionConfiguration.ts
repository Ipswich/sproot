import { ConditionGroupType } from "@sproot/common/automation/ConditionTypes";

export type MonthConditionConfiguration = {
  id: number;
  automationId: number;
  groupType: ConditionGroupType;
  months: number;
};
