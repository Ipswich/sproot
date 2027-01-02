import { ConditionGroupType } from "./ConditionTypes";

export type MonthConditionConfiguration = {
  id: number;
  automationId: number;
  groupType: ConditionGroupType;
  months: number;
};
