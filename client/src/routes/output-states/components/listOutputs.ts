import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";

/** The outputs that have a line of their own. The channels of a group follow the group, so they are left out. */
export function listOutputs(outputs: Record<string, IOutputBase>) {
  return Object.values(outputs)
    .filter(({ parentOutputId }) => parentOutputId == null)
    .map((output) => ({ ...output, name: output.name ?? "" }));
}
