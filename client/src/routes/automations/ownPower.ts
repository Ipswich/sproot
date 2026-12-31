import type { SDBOutputAction } from "@sproot/common/database/SDBOutputAction";
import type { SDBOutputCondition } from "@sproot/common/database/SDBOutputCondition";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";

/** Whether an action changes an output whose power one of the conditions compares. An output in a group follows only the group's actions. */
export function actsOnOwnPower(
  conditions: Pick<SDBOutputCondition, "metric" | "outputId">[],
  actions: Pick<SDBOutputAction, "outputId">[],
  outputs: Record<string, Pick<IOutputBase, "id" | "parentOutputId">>,
): boolean {
  return conditions.some(({ metric, outputId }) => {
    const controllingId =
      Object.values(outputs).find(({ id }) => id === outputId)
        ?.parentOutputId ?? outputId;
    return (
      metric === "watts" &&
      actions.some((action) => action.outputId === controllingId)
    );
  });
}
