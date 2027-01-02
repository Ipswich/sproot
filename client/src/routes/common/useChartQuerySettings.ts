import type { Aggregate } from "@sproot/common/api/v2/Schemas";
import { startTransition, useState } from "react";
import type { ChartQueryControlsProps } from "./ChartQueryControls";
import { useStoredValue } from "./useStoredValue";

/** What a chart shows, kept in local storage under keys that start with the prefix, and the props of its controls. */
export function useChartQuerySettings(keyPrefix: string) {
  const [chartInterval, setChartInterval] = useStoredValue(
    `${keyPrefix}Interval`,
    (stored) => stored ?? "24",
  );
  const [aggregate, setAggregate] = useStoredValue(
    `${keyPrefix}Aggregate`,
    (stored) => (stored ?? "avg") as Aggregate,
  );
  const [downsample, setDownsample] = useStoredValue(
    `${keyPrefix}Downsample`,
    (stored) => stored ?? "auto",
  );
  const [percentile, setPercentile] = useStoredValue(
    `${keyPrefix}Percentile`,
    (stored) => Number(stored ?? "95"),
  );
  const [useCustomRange, setUseCustomRange] = useState(false);
  const [customRange, setCustomRange] = useState<{
    start: Date;
    end: Date;
  } | null>(null);

  const inTransition =
    <T>(set: (value: T) => void) =>
    (value: T) =>
      startTransition(() => set(value));

  const controlProps: ChartQueryControlsProps = {
    chartInterval,
    onChartIntervalChange: inTransition(setChartInterval),
    useCustomRange,
    onUseCustomRangeChange: inTransition(setUseCustomRange),
    customRange,
    onCustomRangeChange: inTransition(setCustomRange),
    aggregate,
    onAggregateChange: inTransition(setAggregate),
    downsample,
    onDownsampleChange: inTransition(setDownsample),
    percentile,
    onPercentileChange: setPercentile,
  };

  return {
    chartInterval,
    customTimeRange: useCustomRange ? customRange : null,
    aggregate,
    downsampleSelection: downsample,
    percentile,
    controlProps,
  };
}
