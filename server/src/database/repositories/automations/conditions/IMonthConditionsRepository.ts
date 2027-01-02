import { MonthConditionConfiguration } from "../../../../automation/conditions/MonthConditionConfiguration";
import { ConditionGroupType } from "../../../../automation/conditions/ConditionTypes";
import { IMonthCondition } from "../../../../automation/conditions/IMonthCondition";
import { IBaseConditionsRepository } from "./IBaseConditionsRepository";

export interface IMonthConditionsRepository extends IBaseConditionsRepository<MonthConditionConfiguration> {
  addAsync(automationId: number, groupType: ConditionGroupType, months: number): Promise<number>;
  updateAsync(automationId: number, condition: IMonthCondition): Promise<void>;
}
