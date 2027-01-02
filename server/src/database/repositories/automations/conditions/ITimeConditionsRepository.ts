import { TimeConditionConfiguration } from "../../../../automation/conditions/TimeConditionConfiguration";
import { ConditionGroupType } from "../../../../automation/conditions/ConditionTypes";
import {
  ITimeCondition,
  TimeConditionPhaseAnchorType,
} from "../../../../automation/conditions/ITimeCondition";
import { IBaseConditionsRepository } from "./IBaseConditionsRepository";

export interface ITimeConditionsRepository extends IBaseConditionsRepository<TimeConditionConfiguration> {
  addAsync(
    automationId: number,
    type: ConditionGroupType,
    startTime: string | undefined | null,
    startOffsetSeconds: number | undefined | null,
    endTime: string | undefined | null,
    endOffsetSeconds: number | undefined | null,
    repeatInterval: number | undefined | null,
    repeatDuration: number | undefined | null,
    phaseAnchorType: TimeConditionPhaseAnchorType | undefined | null,
    phaseAnchorValue: string | undefined | null,
  ): Promise<number>;
  updateAsync(automationId: number, condition: ITimeCondition): Promise<void>;
}
