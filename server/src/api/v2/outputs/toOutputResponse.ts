import { Output, OutputModeState } from "@sproot/common/api/v2/Schemas";
import { SDBOutputState } from "@sproot/common/database/SDBOutputState";
import { IOutputBase } from "@sproot/common/outputs/IOutputBase";

export function toOutputResponse(output: IOutputBase): Output {
  const { state } = output;
  return {
    id: output.id,
    name: output.name,
    model: output.model,
    subcontrollerId: output.subcontrollerId,
    address: output.address,
    pin: output.pin,
    deviceZoneId: output.deviceZoneId,
    parentOutputId: output.parentOutputId,
    isPwm: output.isPwm,
    isInvertedPwm: output.isInvertedPwm,
    color: output.color,
    automationTimeout: output.automationTimeout,
    failsafeValue: output.failsafeValue,
    state: {
      controlMode: state.controlMode,
      manual: toModeState(state.manual),
      automatic: toModeState(state.automatic),
    },
    actionWarnings: output.actionWarnings,
    triggeredBy: output.triggeredBy,
    activeConflict: output.activeConflict,
    power: output.power,
  };
}

function toModeState({ controlMode, value, logTime }: SDBOutputState): OutputModeState {
  return { controlMode, value, logTime };
}
