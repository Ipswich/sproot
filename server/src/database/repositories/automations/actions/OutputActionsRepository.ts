import type { IOutputActionsRepository } from "./IOutputActionsRepository";
import {
  NamedOutputActionConfiguration,
  OutputActionConfiguration,
} from "../../../../automation/outputs/OutputActionConfiguration";
import { OutputCurve } from "@sproot/common/automation/OutputCurve";
import { OutputRange } from "@sproot/common/automation/OutputRange";
import { OutputVariation } from "@sproot/common/automation/OutputVariation";
import { Knex } from "knex";
import { BaseKnexRepository } from "../../utils/BaseKnexRepository";
import type { OutputActionRow } from "../../../Rows";

type NamedOutputActionRow = OutputActionRow & { automationName: string };

function toNamedOutputActionConfiguration(
  row: NamedOutputActionRow,
): NamedOutputActionConfiguration {
  return {
    id: row.id,
    automationId: row.automation_id,
    outputId: row.output_id,
    value: row.value,
    curve: row.curve,
    range: row.range,
    variation: row.variation,
    precedence: row.precedence,
    automationName: row.automationName,
  };
}

export class OutputActionsRepository
  extends BaseKnexRepository
  implements IOutputActionsRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  #selectNamed() {
    return this.connection("output_actions as oa")
      .innerJoin("automations as a", "oa.automation_id", "a.id")
      .select<NamedOutputActionRow[]>("oa.*", "a.name as automationName");
  }

  async getAsync(automationId: number): Promise<NamedOutputActionConfiguration[]> {
    const rows = await this.#selectNamed()
      .where("oa.automation_id", automationId)
      .orderBy("oa.id", "asc");
    return rows.map(toNamedOutputActionConfiguration);
  }

  async getAllAsync(): Promise<NamedOutputActionConfiguration[]> {
    const rows = await this.#selectNamed().orderBy("oa.id", "asc");
    return rows.map(toNamedOutputActionConfiguration);
  }

  async addAsync(
    automationId: number,
    outputId: number,
    value: number | null,
    precedence: OutputActionConfiguration["precedence"],
    curve: OutputCurve | null = null,
    range: OutputRange | null = null,
    variation: OutputVariation | null = null,
  ): Promise<number> {
    return this.insertAndGetIdAsync("output_actions", {
      automation_id: automationId,
      output_id: outputId,
      value,
      curve: serializeJson(curve),
      range: serializeJson(range),
      variation: serializeJson(variation),
      precedence,
    });
  }

  async getOutputActionAsync(actionId: number): Promise<NamedOutputActionConfiguration[]> {
    const rows = await this.#selectNamed().where("oa.id", actionId);
    return rows.map(toNamedOutputActionConfiguration);
  }

  async getActionsByOutputIdAsync(outputId: number): Promise<OutputActionConfiguration[]> {
    const rows = await this.#selectNamed().where("oa.output_id", outputId);
    return rows.map(toNamedOutputActionConfiguration);
  }

  async updateAsync(automationId: number, action: OutputActionConfiguration): Promise<void> {
    return this.table("output_actions")
      .where("automation_id", automationId)
      .and.where("id", action.id)
      .update({
        output_id: action.outputId,
        value: action.value,
        curve: serializeJson(action.curve),
        range: serializeJson(action.range),
        variation: serializeJson(action.variation),
        precedence: action.precedence,
      });
  }

  async deleteAsync(actionId: number): Promise<void> {
    return this.table("output_actions").where("id", actionId).delete();
  }
}

function serializeJson(
  value: OutputCurve | OutputRange | OutputVariation | null | undefined,
): string | null {
  return value == null ? null : JSON.stringify(value);
}
