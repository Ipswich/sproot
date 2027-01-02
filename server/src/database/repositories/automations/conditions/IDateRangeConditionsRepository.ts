import { DateRangeConditionConfiguration } from "../../../../automation/conditions/DateRangeConditionConfiguration";
import { ConditionGroupType } from "../../../../automation/conditions/ConditionTypes";
import { IDateRangeCondition } from "../../../../automation/conditions/IDateRangeCondition";
import { IBaseConditionsRepository } from "./IBaseConditionsRepository";

export interface IDateRangeConditionsRepository extends IBaseConditionsRepository<DateRangeConditionConfiguration> {
  addAsync(
    automationId: number,
    groupType: ConditionGroupType,
    startMonth: number,
    startDate: number,
    endMonth: number,
    endDate: number,
  ): Promise<number>;
  updateAsync(automationId: number, condition: IDateRangeCondition): Promise<void>;
}
