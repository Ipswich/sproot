import { ControlMode } from "../outputs/IOutputBase";

type SDBOutputState = {
  controlMode: ControlMode;
  value: number;
  logTime: Date;
};

export type { SDBOutputState };
