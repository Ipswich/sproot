import {
  ConditionGroupType,
  ConditionOperator,
} from "../../../../automation/conditions/ConditionTypes";
import { ISensorCondition } from "../../../../automation/conditions/ISensorCondition";
import type { ISensorConditionsRepository } from "./ISensorConditionsRepository";
import { SensorConditionConfiguration } from "../../../../automation/conditions/SensorConditionConfiguration";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { Knex } from "knex";
import { BaseKnexRepository } from "../../utils/BaseKnexRepository";
import { getLookbackDate } from "../../../historyQueries";
import { buildViolationPredicate } from "./ViolationPredicate";
import type { SensorConditionRow } from "../../../Rows";

type NamedSensorConditionRow = SensorConditionRow & { sensorName: string };

function toSensorConditionConfiguration(
  row: NamedSensorConditionRow,
): SensorConditionConfiguration {
  return {
    id: row.id,
    automationId: row.automation_id,
    groupType: row.groupType,
    operator: row.operator,
    comparisonValue: row.comparisonValue,
    comparisonLookback: row.comparisonLookback,
    sensorId: row.sensor_id,
    sensorName: row.sensorName,
    readingType: row.readingType,
  };
}

export class SensorConditionsRepository
  extends BaseKnexRepository
  implements ISensorConditionsRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  async getAsync(automationId: number): Promise<SensorConditionConfiguration[]> {
    const rows: NamedSensorConditionRow[] = await this.connection("sensor_conditions as sc")
      .select("sc.*", "s.name as sensorName")
      .innerJoin("sensors as s", "sc.sensor_id", "s.id")
      .where("automation_id", automationId)
      .orderBy("sc.id", "asc");
    return rows.map(toSensorConditionConfiguration);
  }

  async addAsync(
    automationId: number,
    type: ConditionGroupType,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number | null,
    sensorId: number,
    readingType: ReadingType,
  ): Promise<number> {
    return this.insertAndGetIdAsync("sensor_conditions", {
      automation_id: automationId,
      groupType: type,
      operator,
      comparisonValue,
      comparisonLookback,
      sensor_id: sensorId,
      readingType: readingType,
    });
  }

  async updateAsync(automationId: number, condition: ISensorCondition): Promise<void> {
    return this.table("sensor_conditions")
      .where("automation_id", automationId)
      .and.where("id", condition.id)
      .update({
        groupType: condition.groupType,
        operator: condition.operator,
        comparisonValue: condition.comparisonValue,
        comparisonLookback: condition.comparisonLookback,
        sensor_id: condition.sensorId,
        readingType: condition.readingType,
      });
  }

  async getMostRecentViolationAsync(
    sensorId: number,
    readingType: ReadingType,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number,
    now: Date = new Date(),
  ): Promise<Date | null> {
    const violationPredicate = buildViolationPredicate(
      "CAST(d.data AS DOUBLE PRECISION)",
      operator,
    );
    const row = await this.connection("sensor_data as d")
      .select("d.logTime")
      .where("d.sensor_id", sensorId)
      .andWhere("d.metric", readingType)
      .andWhere("d.logTime", ">", getLookbackDate(now, comparisonLookback))
      .andWhereRaw(violationPredicate, [comparisonValue])
      .orderBy("d.logTime", "desc")
      .first();

    return row?.logTime ?? null;
  }

  async deleteAsync(conditionId: number): Promise<void> {
    return this.table("sensor_conditions").where("id", conditionId).delete();
  }
}
