import { Models } from "@sproot/common/sensors/Models";

export type SensorConfiguration = {
  id: number;
  name: string;
  model: keyof typeof Models;
  subcontrollerId: number | null;
  address: string;
  color: string;
  pin: string | null;
  deviceZoneId: number | null;
  lowCalibrationPoint: number | null;
  highCalibrationPoint: number | null;
};
