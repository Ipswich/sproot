import {
  Output,
  OutputModeState as OutputModeStateResponse,
  OutputPower as OutputPowerResponse,
} from "@sproot/common/api/v2/Schemas";
import { OutputModeState } from "../../../outputs/OutputModeState";
import { IOutputBase, OutputPower } from "../../../outputs/base/IOutputBase";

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
    power: output.power && toPowerResponse(output.power),
  };
}

function toModeState({ controlMode, value, logTime }: OutputModeState): OutputModeStateResponse {
  return { controlMode, value, logTime: logTime.toISOString() };
}

function toPowerResponse(power: OutputPower): OutputPowerResponse {
  return { ...power, logTime: power.logTime?.toISOString() ?? null };
}
