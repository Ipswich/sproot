import { OutputAction } from "@sproot/common/api/v2/Schemas";
import { NamedOutputActionConfiguration } from "../../../automation/outputs/OutputActionConfiguration";

export function toOutputActionResponse(action: NamedOutputActionConfiguration): OutputAction {
  return {
    id: action.id,
    outputId: action.outputId,
    automationId: action.automationId,
    automationName: action.automationName,
    value: action.value,
    curve: action.curve ?? null,
    range: action.range ?? null,
    variation: action.variation ?? null,
    precedence: action.precedence,
  };
}
