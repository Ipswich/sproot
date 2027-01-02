import { OutputConditionConfiguration } from "../../../../automation/conditions/OutputConditionConfiguration";
import {
  ConditionGroupType,
  ConditionOperator,
  OutputConditionMetric,
} from "../../../../automation/conditions/ConditionTypes";
import { IOutputCondition } from "../../../../automation/conditions/IOutputCondition";
import { IBaseConditionsRepository } from "./IBaseConditionsRepository";

export interface IOutputConditionsRepository extends IBaseConditionsRepository<OutputConditionConfiguration> {
  addAsync(
    automationId: number,
    type: ConditionGroupType,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number | null,
    outputId: number,
    metric: OutputConditionMetric,
  ): Promise<number>;
  updateAsync(automationId: number, condition: IOutputCondition): Promise<void>;
  /**
   * For watts, switching the output on or off also counts as a violation, and so does each minute that ends 5 minutes
   * or more after the last reading. Shorter gaps are skipped.
   */
  getMostRecentViolationAsync(
    outputId: number,
    metric: OutputConditionMetric,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number,
    now?: Date,
  ): Promise<Date | null>;
}
