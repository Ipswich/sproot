import {
  NamedOutputActionConfiguration,
  OutputActionConfiguration,
} from "../../../../automation/outputs/OutputActionConfiguration";
import { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";
import { OutputCurve } from "@sproot/common/automation/OutputCurve";
import { OutputRange } from "@sproot/common/automation/OutputRange";
import { OutputVariation } from "@sproot/common/automation/OutputVariation";
import { IActionBaseRepository } from "../conditions/IBaseConditionsRepository";

export interface IOutputActionsRepository extends IActionBaseRepository<OutputActionConfiguration> {
  getAllAsync(): Promise<NamedOutputActionConfiguration[]>;
  getAsync(automationId: number): Promise<NamedOutputActionConfiguration[]>;
  addAsync(
    automationId: number,
    outputId: number,
    value: number | null,
    precedence: OutputActionPrecedence,
    curve?: OutputCurve | null,
    range?: OutputRange | null,
    variation?: OutputVariation | null,
  ): Promise<number>;
  getOutputActionAsync(actionId: number): Promise<NamedOutputActionConfiguration[]>;
  getActionsByOutputIdAsync(outputId: number): Promise<OutputActionConfiguration[]>;
  updateAsync(automationId: number, action: OutputActionConfiguration): Promise<void>;
}
