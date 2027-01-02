import { ReadingType } from "@sproot/common/sensors/ReadingType";

export type Reading = {
  metric: ReadingType;
  data: number;
  units: string;
  logTime: Date;
};
