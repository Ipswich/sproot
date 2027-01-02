import { ConditionGroupType } from "../../../../automation/conditions/ConditionTypes";
import { IMonthCondition } from "../../../../automation/conditions/IMonthCondition";
import type { IMonthConditionsRepository } from "./IMonthConditionsRepository";
import { MonthConditionConfiguration } from "../../../../automation/conditions/MonthConditionConfiguration";
import { Knex } from "knex";
import { BaseKnexRepository } from "../../utils/BaseKnexRepository";
import type { MonthConditionRow } from "../../../Rows";

function toMonthConditionConfiguration(row: MonthConditionRow): MonthConditionConfiguration {
  return {
    id: row.id,
    automationId: row.automation_id,
    groupType: row.groupType,
    months: row.months,
  };
}

export class MonthConditionsRepository
  extends BaseKnexRepository
  implements IMonthConditionsRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  async getAsync(automationId: number): Promise<MonthConditionConfiguration[]> {
    const rows = await this.table("month_conditions")
      .where("automation_id", automationId)
      .select("*")
      .orderBy("id", "asc");
    return rows.map(toMonthConditionConfiguration);
  }

  async addAsync(
    automationId: number,
    groupType: ConditionGroupType,
    months: number,
  ): Promise<number> {
    return this.insertAndGetIdAsync("month_conditions", {
      automation_id: automationId,
      groupType,
      months,
    });
  }

  async updateAsync(automationId: number, condition: IMonthCondition): Promise<void> {
    return this.table("month_conditions")
      .where("automation_id", automationId)
      .and.where("id", condition.id)
      .update({ groupType: condition.groupType, months: condition.months });
  }

  async deleteAsync(conditionId: number): Promise<void> {
    return this.table("month_conditions").where("id", conditionId).delete();
  }
}
