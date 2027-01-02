import type { Aggregate } from "@sproot/common/api/v2/Schemas";
import {
  NumberInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
} from "@mantine/core";
import { useState } from "react";
import {
  CHART_AGGREGATE_OPTIONS,
  CHART_DOWNSAMPLE_OPTIONS,
  isOneMinuteDownsample,
} from "../../requests/queryTypes";
import DateRangePicker from "../../components/DateRangePicker";
import {
  DOWNSAMPLE_UNITS,
  isPresetDownsample,
  parseDownsample,
} from "./customDownsample";

const CUSTOM_RESOLUTION = "custom-resolution";
const RESOLUTION_OPTIONS = [
  ...CHART_DOWNSAMPLE_OPTIONS,
  { value: CUSTOM_RESOLUTION, label: "Custom..." },
];
const UNIT_OPTIONS = DOWNSAMPLE_UNITS.map((unit) => ({
  value: unit,
  label: `${unit[0]?.toUpperCase()}${unit.slice(1)}`,
}));

export interface ChartQueryControlsProps {
  chartInterval: string;
  onChartIntervalChange: (value: string) => void;
  useCustomRange: boolean;
  onUseCustomRangeChange: (value: boolean) => void;
  customRange: { start: Date; end: Date } | null;
  onCustomRangeChange: (value: { start: Date; end: Date } | null) => void;
  aggregate: Aggregate;
  onAggregateChange: (value: Aggregate) => void;
  downsample: string;
  onDownsampleChange: (value: string) => void;
  percentile: number;
  onPercentileChange: (value: number) => void;
  aggregateOptions?: readonly { value: Aggregate; label: string }[];
  downsampleOptions?: readonly { value: string; label: string }[];
}

export default function ChartQueryControls({
  chartInterval,
  onChartIntervalChange,
  useCustomRange,
  onUseCustomRangeChange,
  customRange,
  onCustomRangeChange,
  aggregate,
  onAggregateChange,
  downsample,
  onDownsampleChange,
  percentile,
  onPercentileChange,
  aggregateOptions = CHART_AGGREGATE_OPTIONS,
  downsampleOptions = RESOLUTION_OPTIONS,
}: ChartQueryControlsProps) {
  const [isCustomResolution, setIsCustomResolution] = useState(
    !isPresetDownsample(downsample),
  );
  const custom = parseDownsample(downsample);

  return (
    <Stack gap="0" mt="sm" mb="xs">
      <SegmentedControl
        value={useCustomRange ? "custom-range" : chartInterval}
        onChange={(value) => {
          if (value === "custom-range") {
            onUseCustomRangeChange(true);
            return;
          }

          onUseCustomRangeChange(false);
          onChartIntervalChange(value);
        }}
        fullWidth
        size="xs"
        radius="md"
        data={[
          { label: "6 Hours", value: "6" },
          { label: "12 Hours", value: "12" },
          { label: "1 Day", value: "24" },
          { label: "3 Days", value: "72" },
          { label: "1 Week", value: "0" },
          { label: "Custom", value: "custom-range" },
        ]}
      />

      <div
        style={{
          overflow: "hidden",
          maxHeight: useCustomRange ? "100px" : "0px",
          opacity: useCustomRange ? 1 : 0,
          transition: "max-height 0.2s ease, opacity 0.2s ease",
          marginBottom: useCustomRange ? undefined : 0,
        }}
      >
        <DateRangePicker
          withTime
          commitOnClose
          placeholder="Select date range"
          label="Select date range"
          value={
            customRange ? [customRange.start, customRange.end] : [null, null]
          }
          onChange={([start, end]) =>
            onCustomRangeChange(start && end ? { start, end } : null)
          }
        />
      </div>

      <SimpleGrid cols={{ base: 2 }} spacing="sm">
        <Select
          label="Statistic"
          size="xs"
          allowDeselect={false}
          searchable={false}
          disabled={
            isOneMinuteDownsample(downsample) || aggregateOptions.length === 1
          }
          styles={{ input: { cursor: "pointer", caretColor: "transparent" } }}
          value={isOneMinuteDownsample(downsample) ? "raw" : aggregate}
          data={
            isOneMinuteDownsample(downsample)
              ? [{ value: "raw", label: "Raw" }]
              : [...aggregateOptions]
          }
          onChange={(value) => {
            if (value && value !== "raw") {
              onAggregateChange(value as Aggregate);
            }
          }}
        />
        <Select
          label="Resolution"
          size="xs"
          allowDeselect={false}
          searchable={false}
          styles={{ input: { cursor: "pointer", caretColor: "transparent" } }}
          value={isCustomResolution ? CUSTOM_RESOLUTION : downsample}
          data={[...downsampleOptions]}
          onChange={(value) => {
            if (value === null) {
              return;
            }
            const isCustom = value === CUSTOM_RESOLUTION;
            setIsCustomResolution(isCustom);
            onDownsampleChange(
              isCustom ? `${custom.amount} ${custom.unit}` : value,
            );
          }}
        />
      </SimpleGrid>

      <div
        style={{
          overflow: "hidden",
          maxHeight: isCustomResolution ? "120px" : "0px",
          opacity: isCustomResolution ? 1 : 0,
          transition: "max-height 0.2s ease, opacity 0.2s ease",
          marginBottom: isCustomResolution ? undefined : 0,
        }}
      >
        <SimpleGrid cols={{ base: 2 }} spacing="sm">
          <NumberInput
            label="Custom resolution"
            size="xs"
            min={1}
            autoComplete="off"
            value={custom.amount}
            onChange={(value) => {
              if (typeof value === "number" && Number.isFinite(value)) {
                onDownsampleChange(`${value} ${custom.unit}`);
              }
            }}
          />
          <Select
            label="Unit"
            size="xs"
            searchable={false}
            allowDeselect={false}
            styles={{ input: { cursor: "pointer", caretColor: "transparent" } }}
            value={custom.unit}
            data={UNIT_OPTIONS}
            onChange={(unit) =>
              unit && onDownsampleChange(`${custom.amount} ${unit}`)
            }
          />
        </SimpleGrid>
      </div>

      <div
        style={{
          overflow: "hidden",
          maxHeight: aggregate === "percentile" ? "60px" : "0px",
          opacity: aggregate === "percentile" ? 1 : 0,
          transition: "max-height 0.2s ease, opacity 0.2s ease",
          marginBottom: aggregate === "percentile" ? undefined : 0,
        }}
      >
        <NumberInput
          label="Percentile"
          size="xs"
          min={1}
          max={99.9}
          step={1}
          decimalScale={1}
          autoComplete="off"
          value={percentile}
          onChange={(value) => {
            if (typeof value === "number" && Number.isFinite(value)) {
              onPercentileChange(value);
            }
          }}
        />
      </div>
    </Stack>
  );
}
