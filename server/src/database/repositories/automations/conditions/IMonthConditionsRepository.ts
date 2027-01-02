import { MonthConditionConfiguration } from "../../../../automation/conditions/MonthConditionConfiguration";
import { ConditionGroupType } from "@sproot/common/automation/ConditionTypes";
import { IMonthCondition } from "@sproot/common/automation/IMonthCondition";
import { IBaseConditionsRepository } from "./IBaseConditionsRepository";

export interface IMonthConditionsRepository extends IBaseConditionsRepository<MonthConditionConfiguration> {
  addAsync(automationId: number, groupType: ConditionGroupType, months: number): Promise<number>;
  updateAsync(automationId: number, condition: IMonthCondition): Promise<void>;
}
