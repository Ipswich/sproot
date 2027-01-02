import { Models } from "@sproot/common/outputs/Models";

export type OutputConfiguration = {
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
  automationTimeout: number;
  /** The value an ESP32 output goes to when Sproot is unreachable, or null to hold its value. */
  failsafeValue: number | null;
};
