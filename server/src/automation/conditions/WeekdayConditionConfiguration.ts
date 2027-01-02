import { ConditionGroupType } from "@sproot/common/automation/ConditionTypes";

export type WeekdayConditionConfiguration = {
  id: number;
  automationId: number;
  groupType: ConditionGroupType;
  weekdays: number;
};
