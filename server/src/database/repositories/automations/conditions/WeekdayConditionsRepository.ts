import { ConditionGroupType } from "../../../../automation/conditions/ConditionTypes";
import { IWeekdayCondition } from "../../../../automation/conditions/IWeekdayCondition";
import type { IWeekdayConditionsRepository } from "./IWeekdayConditionsRepository";
import { WeekdayConditionConfiguration } from "../../../../automation/conditions/WeekdayConditionConfiguration";
import { Knex } from "knex";
import { BaseKnexRepository } from "../../utils/BaseKnexRepository";
import type { WeekdayConditionRow } from "../../../Rows";

function toWeekdayConditionConfiguration(row: WeekdayConditionRow): WeekdayConditionConfiguration {
  return {
    id: row.id,
    automationId: row.automation_id,
    groupType: row.groupType,
    weekdays: row.weekdays,
  };
}

export class WeekdayConditionsRepository
  extends BaseKnexRepository
  implements IWeekdayConditionsRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  async getAsync(automationId: number): Promise<WeekdayConditionConfiguration[]> {
    const rows = await this.table("weekday_conditions")
      .where("automation_id", automationId)
      .select("*")
      .orderBy("id", "asc");
    return rows.map(toWeekdayConditionConfiguration);
  }

  async addAsync(
    automationId: number,
    groupType: ConditionGroupType,
    weekdays: number,
  ): Promise<number> {
    return this.insertAndGetIdAsync("weekday_conditions", {
      automation_id: automationId,
      groupType,
      weekdays,
    });
  }

  async updateAsync(automationId: number, condition: IWeekdayCondition): Promise<void> {
    return this.table("weekday_conditions")
      .where("automation_id", automationId)
      .and.where("id", condition.id)
      .update({ groupType: condition.groupType, weekdays: condition.weekdays });
  }

  async deleteAsync(conditionId: number): Promise<void> {
    return this.table("weekday_conditions").where("id", conditionId).delete();
  }
}
