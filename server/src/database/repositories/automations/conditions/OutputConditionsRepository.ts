import {
  ConditionGroupType,
  ConditionOperator,
  OutputConditionMetric,
} from "@sproot/common/automation/ConditionTypes";
import { MISSING_READING_MILLISECONDS } from "@sproot/common/sensors/MissingReading";
import { IOutputCondition } from "@sproot/common/automation/IOutputCondition";
import type { IOutputConditionsRepository } from "./IOutputConditionsRepository";
import { SDBOutputCondition } from "@sproot/common/database/SDBOutputCondition";
import { Knex } from "knex";
import { BaseKnexRepository } from "../../utils/BaseKnexRepository";
import { getLookbackDate } from "../../../databaseQueryUtils";
import { buildViolationPredicate } from "./ViolationPredicate";

export class OutputConditionsRepository
  extends BaseKnexRepository
  implements IOutputConditionsRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  async getAsync(automationId: number): Promise<SDBOutputCondition[]> {
    const rows: SDBOutputCondition[] = await this.connection("output_conditions as oc")
      .select([
        "oc.id",
        "oc.automation_id as automationId",
        "oc.groupType",
        "oc.operator",
        "oc.comparisonValue",
        "oc.comparisonLookback",
        "oc.output_id as outputId",
        "oc.metric",
        "o.name as outputName",
      ])
      .innerJoin("outputs as o", "oc.output_id", "o.id")
      .where("automation_id", automationId)
      .orderBy("oc.id", "asc");
    return rows.map((row) => ({ ...row, comparisonValue: Number(row.comparisonValue) }));
  }

  async addAsync(
    automationId: number,
    type: ConditionGroupType,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number | null,
    outputId: number,
    metric: OutputConditionMetric,
  ): Promise<number> {
    return this.insertAndGetIdAsync("output_conditions", {
      automation_id: automationId,
      groupType: type,
      operator,
      comparisonValue,
      comparisonLookback,
      output_id: outputId,
      metric,
    });
  }

  async updateAsync(automationId: number, condition: IOutputCondition): Promise<void> {
    return this.connection("output_conditions")
      .where("automation_id", automationId)
      .and.where("id", condition.id)
      .update({
        groupType: condition.groupType,
        operator: condition.operator,
        comparisonValue: condition.comparisonValue,
        comparisonLookback: condition.comparisonLookback,
        output_id: condition.outputId,
        metric: condition.metric,
      });
  }

  async getMostRecentViolationAsync(
    outputId: number,
    metric: OutputConditionMetric,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number,
    now: Date = new Date(),
  ): Promise<Date | null> {
    const lookbackDate = getLookbackDate(now, comparisonLookback);
    const history = this.connection("output_data").where("output_id", outputId);
    const violation = this.connection.queryBuilder().select("d.logTime");
    if (metric === "watts") {
      violation
        .from(
          history
            .where("logTime", ">", new Date(lookbackDate.getTime() - MISSING_READING_MILLISECONDS))
            .select("logTime", "watts", "value")
            .select(
              this.connection.raw('LAG("value") OVER (ORDER BY "logTime") AS "previousValue"'),
              this.connection.raw(
                'MAX("logTime") FILTER (WHERE "watts" IS NOT NULL) OVER (ORDER BY "logTime") AS "lastReadingTime"',
              ),
            )
            .as("d"),
        )
        .where((builder) =>
          builder
            .whereRaw(buildViolationPredicate("d.watts::numeric", operator), [comparisonValue])
            .orWhereRaw('(d."value" > 0) <> (d."previousValue" > 0)')
            .orWhereRaw(
              `d."logTime" - COALESCE(d."lastReadingTime", '-infinity') >= ? * INTERVAL '1 millisecond'`,
              [MISSING_READING_MILLISECONDS],
            ),
        );
    } else {
      violation
        .from(history.as("d"))
        .whereRaw(buildViolationPredicate("d.value::numeric", operator), [comparisonValue]);
    }
    const row = await violation
      .andWhere("d.logTime", ">", lookbackDate)
      .orderBy("d.logTime", "desc")
      .first();

    return row?.logTime != null ? new Date(row.logTime) : null;
  }

  async deleteAsync(conditionId: number): Promise<void> {
    return this.connection("output_conditions").where("id", conditionId).delete();
  }
}
