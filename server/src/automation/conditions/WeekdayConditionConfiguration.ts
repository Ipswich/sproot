import { ConditionGroupType } from "./ConditionTypes";

export type WeekdayConditionConfiguration = {
  id: number;
  automationId: number;
  groupType: ConditionGroupType;
  weekdays: number;
};
