import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";

/** An output with only what the action components read. */
export function testOutput(
  output: Pick<IOutputBase, "id" | "name"> & Partial<IOutputBase>,
): IOutputBase {
  return {
    parentOutputId: null,
    isPwm: false,
    actionWarnings: [],
    activeConflict: null,
    ...output,
  } as unknown as IOutputBase;
}
