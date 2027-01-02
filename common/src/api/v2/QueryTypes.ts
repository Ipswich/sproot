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

export const SENSOR_AGGREGATE_TABLES: Record<string, string> = {
  "5m": "sensor_data_5m",
  "1h": "sensor_data_1h",
  "1d": "sensor_data_1d",
};
