import {
  ConditionGroupType,
  ConditionOperator,
  OutputConditionMetric,
} from "../../../../automation/conditions/ConditionTypes";
import { MISSING_READING_MILLISECONDS } from "@sproot/common/sensors/MissingReading";
import { IOutputCondition } from "../../../../automation/conditions/IOutputCondition";
import type { IOutputConditionsRepository } from "./IOutputConditionsRepository";
import { OutputConditionConfiguration } from "../../../../automation/conditions/OutputConditionConfiguration";
import { Knex } from "knex";
import { BaseKnexRepository } from "../../utils/BaseKnexRepository";
import { getLookbackDate } from "../../../historyQueries";
import { buildViolationPredicate } from "./ViolationPredicate";
import type { OutputConditionRow } from "../../../Rows";

type NamedOutputConditionRow = OutputConditionRow & { outputName: string };

function toOutputConditionConfiguration(
  row: NamedOutputConditionRow,
): OutputConditionConfiguration {
  return {
    id: row.id,
    automationId: row.automation_id,
    groupType: row.groupType,
    operator: row.operator,
    comparisonValue: row.comparisonValue,
    comparisonLookback: row.comparisonLookback,
    outputId: row.output_id,
    outputName: row.outputName,
    metric: row.metric,
  };
}

export class OutputConditionsRepository
  extends BaseKnexRepository
  implements IOutputConditionsRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  async getAsync(automationId: number): Promise<OutputConditionConfiguration[]> {
    const rows: NamedOutputConditionRow[] = await this.connection("output_conditions as oc")
      .select("oc.*", "o.name as outputName")
      .innerJoin("outputs as o", "oc.output_id", "o.id")
      .where("automation_id", automationId)
      .orderBy("oc.id", "asc");
    return rows.map(toOutputConditionConfiguration);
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
    return this.table("output_conditions")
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
    const history = this.table("output_data").where("output_id", outputId);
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

    return row?.logTime ?? null;
  }

  async deleteAsync(conditionId: number): Promise<void> {
    return this.table("output_conditions").where("id", conditionId).delete();
  }
}
