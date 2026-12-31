import type { Output } from "@sproot/common/api/v2/Schemas";

/** The outputs that have a line of their own. The channels of a group follow the group, so they are left out. */
export function listOutputs(outputs: Output[]) {
  return outputs
    .filter(({ parentOutputId }) => parentOutputId == null)
    .map((output) => ({ ...output, name: output.name ?? "" }));
}
