export type OutputMetric = "value" | "watts" | "volts" | "amps" | "energy";
export type OutputPowerMetric = Exclude<OutputMetric, "value">;

export const OUTPUT_METRIC_UNITS: Record<OutputMetric, string> = {
  value: "%",
  watts: "W",
  volts: "V",
  amps: "A",
  energy: "kWh",
};
