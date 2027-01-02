import { ControlMode } from "./base/IOutputBase";

export type OutputModeState = {
  controlMode: ControlMode;
  value: number;
  logTime: Date;
};
