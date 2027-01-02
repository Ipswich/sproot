import { WeekdayConditionConfiguration } from "../../../../automation/conditions/WeekdayConditionConfiguration";
import { ConditionGroupType } from "../../../../automation/conditions/ConditionTypes";
import { IWeekdayCondition } from "../../../../automation/conditions/IWeekdayCondition";
import { IBaseConditionsRepository } from "./IBaseConditionsRepository";

export interface IWeekdayConditionsRepository extends IBaseConditionsRepository<WeekdayConditionConfiguration> {
  addAsync(automationId: number, groupType: ConditionGroupType, weekdays: number): Promise<number>;
  updateAsync(automationId: number, condition: IWeekdayCondition): Promise<void>;
}
