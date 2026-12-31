import { ControlMode, type Output } from "@sproot/common/api/v2/Schemas";

/** An output with only what the components read. */
export function testOutput(
  output: Pick<Output, "id" | "name"> & Partial<Output>,
): Output {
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
  } as unknown as Output;
}
