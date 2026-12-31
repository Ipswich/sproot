import type { SDBOutputAction } from "@sproot/common/database/SDBOutputAction";
import type { SDBOutputCondition } from "@sproot/common/database/SDBOutputCondition";
import type { Output } from "@sproot/common/api/v2/Schemas";

/** Whether an action changes an output whose power one of the conditions compares. An output in a group follows only the group's actions. */
export function actsOnOwnPower(
  conditions: Pick<SDBOutputCondition, "metric" | "outputId">[],
  actions: Pick<SDBOutputAction, "outputId">[],
  outputs: Pick<Output, "id" | "parentOutputId">[],
): boolean {
  return conditions.some(({ metric, outputId }) => {
    const controllingId =
      outputs.find(({ id }) => id === outputId)?.parentOutputId ?? outputId;
    return (
      metric === "watts" &&
      actions.some((action) => action.outputId === controllingId)
    );
  });
}
