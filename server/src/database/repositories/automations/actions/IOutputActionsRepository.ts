import { SDBNamedOutputAction, SDBOutputAction } from "@sproot/common/database/SDBOutputAction";
import { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";
import { OutputCurve } from "@sproot/common/automation/OutputCurve";
import { OutputRange } from "@sproot/common/automation/OutputRange";
import { OutputVariation } from "@sproot/common/automation/OutputVariation";
import { IActionBaseRepository } from "../conditions/IBaseConditionsRepository";

export interface IOutputActionsRepository extends IActionBaseRepository<SDBOutputAction> {
  getAllAsync(): Promise<SDBNamedOutputAction[]>;
  getAsync(automationId: number): Promise<SDBNamedOutputAction[]>;
  addAsync(
    automationId: number,
    outputId: number,
    value: number | null,
    precedence: OutputActionPrecedence,
    curve?: OutputCurve | null,
    range?: OutputRange | null,
    variation?: OutputVariation | null,
  ): Promise<number>;
  getOutputActionAsync(actionId: number): Promise<SDBNamedOutputAction[]>;
  getActionsByOutputIdAsync(outputId: number): Promise<SDBOutputAction[]>;
  updateAsync(automationId: number, action: SDBOutputAction): Promise<void>;
}
