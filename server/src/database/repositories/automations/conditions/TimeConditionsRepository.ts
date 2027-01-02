import { ConditionGroupType } from "../../../../automation/conditions/ConditionTypes";
import {
  ITimeCondition,
  TimeConditionPhaseAnchorType,
} from "../../../../automation/conditions/ITimeCondition";
import type { ITimeConditionsRepository } from "./ITimeConditionsRepository";
import { TimeConditionConfiguration } from "../../../../automation/conditions/TimeConditionConfiguration";
import { Knex } from "knex";
import { BaseKnexRepository } from "../../utils/BaseKnexRepository";
import type { TimeConditionRow } from "../../../Rows";

function toTimeConditionConfiguration(row: TimeConditionRow): TimeConditionConfiguration {
  return {
    id: row.id,
    automationId: row.automation_id,
    groupType: row.groupType,
    startTime: row.startTime,
    startOffsetSeconds: row.startOffsetSeconds,
    endTime: row.endTime,
    endOffsetSeconds: row.endOffsetSeconds,
    repeatInterval: row.repeatInterval,
    repeatDuration: row.repeatDuration,
    phaseAnchorType: row.phaseAnchorType,
    phaseAnchorValue: row.phaseAnchorValue,
  };
}

export class TimeConditionsRepository
  extends BaseKnexRepository
  implements ITimeConditionsRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  async getAsync(automationId: number): Promise<TimeConditionConfiguration[]> {
    const rows = await this.table("time_conditions")
      .where("automation_id", automationId)
      .select("*")
      .orderBy("id", "asc");
    return rows.map(toTimeConditionConfiguration);
  }

  async addAsync(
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
  ): Promise<number> {
    return this.insertAndGetIdAsync("time_conditions", {
      automation_id: automationId,
      groupType: type,
      startTime,
      startOffsetSeconds,
      endTime,
      endOffsetSeconds,
      repeatInterval,
      repeatDuration,
      phaseAnchorType,
      phaseAnchorValue,
    });
  }

  async updateAsync(automationId: number, condition: ITimeCondition): Promise<void> {
    return this.table("time_conditions")
      .where("automation_id", automationId)
      .and.where("id", condition.id)
      .update({
        groupType: condition.groupType,
        startTime: condition.startTime,
        startOffsetSeconds: condition.startOffsetSeconds,
        endTime: condition.endTime,
        endOffsetSeconds: condition.endOffsetSeconds,
        repeatInterval: condition.repeatInterval,
        repeatDuration: condition.repeatDuration,
        phaseAnchorType: condition.phaseAnchorType,
        phaseAnchorValue: condition.phaseAnchorValue,
      });
  }

  async deleteAsync(conditionId: number): Promise<void> {
    return this.table("time_conditions").where("id", conditionId).delete();
  }
}
