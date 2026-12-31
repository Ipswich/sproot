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
 * from the raw data.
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

export const VALID_OUTPUT_METRICS = ["value", "watts", "volts", "amps", "energy"] as const;
export type OutputMetric = (typeof VALID_OUTPUT_METRICS)[number];
export type OutputPowerMetric = Exclude<OutputMetric, "value">;

export const OUTPUT_METRIC_UNITS: Record<OutputMetric, string> = {
  value: "%",
  watts: "W",
  volts: "V",
  amps: "A",
  energy: "kWh",
};

export function getDefaultOutputAggregates(metric: OutputMetric = "value"): Aggregate[] {
  return metric === "energy" ? ["sum"] : [...DEFAULT_AGGREGATES];
}

export const SENSOR_AGGREGATE_TABLES: Record<string, string> = {
  "5m": "sensor_data_5m",
  "1h": "sensor_data_1h",
  "1d": "sensor_data_1d",
};

export const OUTPUT_AGGREGATE_TABLES: Record<string, string> = {
  "5m": "output_data_5m",
  "1h": "output_data_1h",
  "1d": "output_data_1d",
};

export const OUTPUT_POWER_AGGREGATE_TABLES: Record<string, string> = {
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
  readingTypes?: string[];
  aggregates?: Aggregate[];
  percentile?: number; // 0-1, default 0.5
}

export interface OutputDataQueryRequest extends DataQueryRequestBase {
  id: number;
  metric?: OutputMetric;
  aggregates?: Aggregate[];
  percentile?: number; // 0-1, default 0.5
}

export interface DataQueryResponseBase {
  data: unknown;
  nextCursor?: string; // base64-encoded ISO 8601 timestamp for next page
}

export interface DataQueryXAxis {
  field: string;
  values: string[];
}

export interface DeviceDataQueryRow {
  id: number;
  name: string;
  units: string;
  statistics: Record<string, (number | null)[]>;
}

export interface SensorDataQueryResponse {
  xAxis: DataQueryXAxis;
  data: DeviceDataQueryRow | null;
  nextCursor?: string; // base64-encoded ISO 8601 timestamp for next page
}

export interface OutputDataQueryResponse {
  xAxis: DataQueryXAxis;
  data: DeviceDataQueryRow | null;
  nextCursor?: string; // base64-encoded ISO 8601 timestamp for next page
}
