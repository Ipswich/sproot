import { ConditionGroupType } from "./ConditionTypes";

export type DateRangeConditionConfiguration = {
  id: number;
  automationId: number;
  groupType: ConditionGroupType;
  startMonth: number;
  startDate: number;
  endMonth: number;
  endDate: number;
};
