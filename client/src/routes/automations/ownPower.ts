import type {
  Output,
  OutputAction,
  OutputCondition,
} from "@sproot/common/api/v2/Schemas";

/** Whether an action changes an output whose power one of the conditions compares. An output in a group follows only the group's actions. */
export function actsOnOwnPower(
  conditions: Pick<OutputCondition, "metric" | "outputId">[],
  actions: Pick<OutputAction, "outputId">[],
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
