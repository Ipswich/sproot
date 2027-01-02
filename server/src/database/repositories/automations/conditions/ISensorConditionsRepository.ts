import { SensorConditionConfiguration } from "../../../../automation/conditions/SensorConditionConfiguration";
import {
  ConditionGroupType,
  ConditionOperator,
} from "../../../../automation/conditions/ConditionTypes";
import { ISensorCondition } from "../../../../automation/conditions/ISensorCondition";
import { IBaseConditionsRepository } from "./IBaseConditionsRepository";

export interface ISensorConditionsRepository extends IBaseConditionsRepository<SensorConditionConfiguration> {
  addAsync(
    automationId: number,
    type: ConditionGroupType,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number | null,
    sensorId: number,
    readingType: string,
  ): Promise<number>;
  updateAsync(automationId: number, condition: ISensorCondition): Promise<void>;
  getMostRecentViolationAsync(
    sensorId: number,
    readingType: string,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number,
    now?: Date,
  ): Promise<Date | null>;
}
