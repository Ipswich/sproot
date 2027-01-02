import {
  OUTPUT_METRIC_UNITS,
  type OutputPowerMetric,
} from "@sproot/common/outputs/OutputMetric";

/** How often the server reads the meters. */
export const POWER_REFRESH_MS = 10_000;

export const POWER_METRIC_LABELS: Record<OutputPowerMetric, string> = {
  watts: "Power",
  energy: "Energy",
  volts: "Voltage",
  amps: "Current",
};

const DECIMALS: Record<OutputPowerMetric, number> = {
  watts: 1,
  energy: 2,
  volts: 1,
  amps: 2,
};

export function parsePowerMetric(stored: string | null): OutputPowerMetric {
  return stored !== null && stored in POWER_METRIC_LABELS
    ? (stored as OutputPowerMetric)
    : "watts";
}

export function formatPowerValue(
  value: number | null | undefined,
  metric: OutputPowerMetric,
): string {
  return value == null
    ? "–"
    : `${value.toFixed(DECIMALS[metric])} ${OUTPUT_METRIC_UNITS[metric]}`;
}
