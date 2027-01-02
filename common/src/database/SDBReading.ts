import { ReadingType } from "../sensors/ReadingType";

type SDBReading = {
  metric: ReadingType;
  data: number;
  units: string;
  logTime: Date;
};

export type { SDBReading };
