import { OutputModeState } from "../OutputModeState";
import { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";
import { Models } from "@sproot/common/outputs/Models";

const ControlMode = {
  manual: "manual",
  automatic: "automatic",
} as const;
type ControlMode = keyof typeof ControlMode;

interface IOutputBase {
  id: number;
  model: keyof typeof Models;
  subcontrollerId: number | null;
  address: string;
  name: string;
  pin: string;
  deviceZoneId: number | null;
  parentOutputId: number | null;
  isPwm: boolean;
  isInvertedPwm: boolean;
  color: string;
  state: IOutputState;
  automationTimeout: number;
  failsafeValue: number | null;
  actionWarnings: OutputActionWarning[];
  activeConflict: OutputActionConflict | null;
  triggeredBy: OutputActionParticipant[];
  /** Null when the output has no meter. With a meter but no current reading, its values are null. */
  power: OutputPower | null;
}

type OutputPowerValues = {
  watts: number | null;
  volts: number | null;
  amps: number | null;
};

type OutputPower = OutputPowerValues & {
  /** True when a group's watts leave out children that have no meter, or are not known to have one. */
  isPartial: boolean;
  logTime: Date | null;
};

type IOutputState = {
  manual: OutputModeState;
  automatic: OutputModeState;
  controlMode: ControlMode;
  value: number;
};

type OutputActionParticipant = {
  automationId: number;
  automationName: string;
};

type OutputActionWarning = {
  precedence: OutputActionPrecedence;
  actions: OutputActionParticipant[];
};

type OutputActionConflict = {
  precedence: OutputActionPrecedence;
  actions: Array<
    OutputActionParticipant & {
      value: number;
    }
  >;
};

export { ControlMode };
export type {
  IOutputBase,
  IOutputState,
  OutputActionConflict,
  OutputActionParticipant,
  OutputActionWarning,
  OutputPower,
  OutputPowerValues,
};
