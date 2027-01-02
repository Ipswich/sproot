import { PrecomputedInterval } from "@sproot/common/history/PrecomputedInterval";
import { OutputMetric } from "@sproot/common/outputs/OutputMetric";
import { ReadingType } from "@sproot/common/sensors/ReadingType";

export const VALID_AGGREGATES = [
  "min",
  "max",
  "avg",
  "count",
  "sum",
  "stddev",
  "percentile",
  "first",
  "last",
] as const;
export type Aggregate = (typeof VALID_AGGREGATES)[number];

/**
 * Any PostgreSQL interval. 5m, 1h and 1d are read from continuous aggregates, and others are computed
 * from the raw data. Whole days follow the server's time zone.
 */
export type Downsample = string;

export const DOWNSAMPLE_TO_BUCKET_MINUTES: Record<string, number> = {
  "5m": 5,
  "1h": 60,
  "1d": 1440,
};

export const DEFAULT_LIMIT = 500;
export const MAX_LIMIT = 10000;
export const DEFAULT_AGGREGATES: Aggregate[] = ["avg", "min", "max"];

export function getDefaultOutputAggregates(metric: OutputMetric = "value"): Aggregate[] {
  return metric === "energy" ? ["sum"] : [...DEFAULT_AGGREGATES];
}

/** The days of the "1d" aggregates are in UTC, so daily values are added up from the others. */
export type AggregateTables = Record<PrecomputedInterval, string>;

export const SENSOR_AGGREGATE_TABLES: AggregateTables = {
  "5m": "sensor_data_5m",
  "1h": "sensor_data_1h",
  "1d": "sensor_data_1d",
};

export const OUTPUT_AGGREGATE_TABLES: AggregateTables = {
  "5m": "output_data_5m",
  "1h": "output_data_1h",
  "1d": "output_data_1d",
};

export const OUTPUT_POWER_AGGREGATE_TABLES: AggregateTables = {
  "5m": "output_power_5m",
  "1h": "output_power_1h",
  "1d": "output_power_1d",
};

export const BUCKET_MINUTES_TO_SENSOR_TABLE: Record<number, string> = {
  5: "sensor_data_5m",
  60: "sensor_data_1h",
  1440: "sensor_data_1d",
};

export const BUCKET_MINUTES_TO_OUTPUT_TABLE: Record<number, string> = {
  5: "output_data_5m",
  60: "output_data_1h",
  1440: "output_data_1d",
};

export interface DataQueryRequestBase {
  timeRange: {
    start: string; // ISO 8601
    end: string; // ISO 8601
  };
  downsample?: Downsample;
  cursor?: string; // base64-encoded ISO 8601 timestamp
  limit?: number;
}

export interface SensorDataQueryRequest extends DataQueryRequestBase {
  id: number;
  readingTypes?: ReadingType[];
  aggregates?: Aggregate[];
  percentile?: number; // 0-1, default 0.5
}

export interface OutputDataQueryRequest extends DataQueryRequestBase {
  id: number;
  metric?: OutputMetric;
  aggregates?: Aggregate[];
  percentile?: number; // 0-1, default 0.5
}

/** The history of one sensor reading type or one output. Each statistic has a value for every time of its page. */
export interface DeviceHistory {
  id: number;
  name: string;
  units: string;
  statistics: Partial<Record<Aggregate, (number | null)[]>>;
}

export interface HistoryPage {
  xAxis: {
    field: string;
    values: string[]; // ISO 8601
  };
  /** Null when nothing was recorded in the time range. */
  data: DeviceHistory | null;
  nextCursor?: string; // base64-encoded ISO 8601 timestamp for next page
}
