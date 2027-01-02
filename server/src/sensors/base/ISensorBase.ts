import { Models } from "@sproot/common/sensors/Models";
import { ReadingType } from "@sproot/common/sensors/ReadingType";

interface ISensorBase {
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
  lastReading: Partial<Record<ReadingType, number | undefined>>;
  lastReadingTime: Date | null;
  readonly units: Partial<Record<ReadingType, string>>;
}

export type { ISensorBase };
