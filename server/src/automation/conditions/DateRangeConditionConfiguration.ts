import { ConditionGroupType } from "@sproot/common/automation/ConditionTypes";

export type DateRangeConditionConfiguration = {
  id: number;
  automationId: number;
  groupType: ConditionGroupType;
  startMonth: number;
  startDate: number;
  endMonth: number;
  endDate: number;
};
