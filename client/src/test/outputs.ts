import {
  ControlMode,
  type IOutputBase,
} from "@sproot/common/outputs/IOutputBase";

/** An output with only what the components read. */
export function testOutput(
  output: Pick<IOutputBase, "id" | "name"> & Partial<IOutputBase>,
): IOutputBase {
  return {
    parentOutputId: null,
    deviceZoneId: null,
    color: "teal",
    state: {
      controlMode: ControlMode.manual,
      manual: { value: 0 },
      automatic: { value: 0 },
    },
    triggeredBy: [],
    isPwm: false,
    actionWarnings: [],
    activeConflict: null,
    power: null,
    ...output,
  } as unknown as IOutputBase;
}
