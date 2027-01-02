import { ConditionGroupType } from "../../../../automation/conditions/ConditionTypes";
import { IDateRangeCondition } from "../../../../automation/conditions/IDateRangeCondition";
import type { IDateRangeConditionsRepository } from "./IDateRangeConditionsRepository";
import { DateRangeConditionConfiguration } from "../../../../automation/conditions/DateRangeConditionConfiguration";
import { Knex } from "knex";
import { BaseKnexRepository } from "../../utils/BaseKnexRepository";
import type { DateRangeConditionRow } from "../../../Rows";

function toDateRangeConditionConfiguration(
  row: DateRangeConditionRow,
): DateRangeConditionConfiguration {
  return {
    id: row.id,
    automationId: row.automation_id,
    groupType: row.groupType,
    startMonth: row.startMonth,
    startDate: row.startDate,
    endMonth: row.endMonth,
    endDate: row.endDate,
  };
}

export class DateRangeConditionsRepository
  extends BaseKnexRepository
  implements IDateRangeConditionsRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  async getAsync(automationId: number): Promise<DateRangeConditionConfiguration[]> {
    const rows = await this.table("date_range_conditions")
      .where("automation_id", automationId)
      .select("*")
      .orderBy("id", "asc");
    return rows.map(toDateRangeConditionConfiguration);
  }

  async addAsync(
    automationId: number,
    groupType: ConditionGroupType,
    startMonth: number,
    startDate: number,
    endMonth: number,
    endDate: number,
  ): Promise<number> {
    return this.insertAndGetIdAsync("date_range_conditions", {
      automation_id: automationId,
      groupType,
      startMonth,
      startDate,
      endMonth,
      endDate,
    });
  }

  async updateAsync(automationId: number, condition: IDateRangeCondition): Promise<void> {
    return this.table("date_range_conditions")
      .where("automation_id", automationId)
      .and.where("id", condition.id)
      .update({
        groupType: condition.groupType,
        startMonth: condition.startMonth,
        startDate: condition.startDate,
        endMonth: condition.endMonth,
        endDate: condition.endDate,
      });
  }

  async deleteAsync(conditionId: number): Promise<void> {
    return this.table("date_range_conditions").where("id", conditionId).delete();
  }
}
