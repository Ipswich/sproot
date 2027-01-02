import type { Aggregate } from "@sproot/common/api/v2/Schemas";
import { LineChart } from "@mantine/charts";
import { Box, LoadingOverlay, Paper, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { formatNumberForDisplay } from "@sproot/common/utility/DisplayFormats";
import {
  formatDateForDisplay,
  formatTickValue,
} from "../../../utils/displayFormats";
import { useMemo } from "react";
import {
  ChartSeries,
  DataPoint,
  DataSeries,
} from "../../../requests/chartDataTypes";
import {
  getDownsampleMinutes,
  isUnitlessAggregate,
} from "../../../requests/queryTypes";
import ActiveDot from "../../common/ActiveDot";
import { CHART_HEIGHT } from "../../common/chartHeight";
import { lineStyle } from "../../common/lineHighlight";
import { smoothSteps } from "./smoothSteps";

export interface StatesChartProps {
  dataSeries: DataSeries;
  chartSeries: ChartSeries[];
  chartRendering: boolean;
  showEmptyState?: boolean;
  allOutputsHidden?: boolean;
  valueSuffix?: string;
  aggregate?: Aggregate;
  downsample?: string;
}

export default function StatesChart({
  dataSeries,
  chartSeries,
  chartRendering,
  showEmptyState,
  allOutputsHidden,
  valueSuffix = "%",
  aggregate,
  downsample,
}: StatesChartProps) {
  const data = useMemo(
    () =>
      (isPercentage(aggregate)
        ? smoothSteps(
            dataSeries,
            chartSeries.map(({ name }) => name),
          )
        : dataSeries
      ).map((dataPoint) => {
        const { units: _, ...rest } = dataPoint;
        return rest;
      }),
    [aggregate, chartSeries, dataSeries],
  );
  const isMobile = useMediaQuery("(max-width: 768px)");

  return (
    <Box pos="relative">
      <LoadingOverlay
        style={{ height: "100%", pointerEvents: "none" }}
        visible={chartRendering}
        zIndex={90}
        overlayProps={{
          backgroundOpacity: 0.92,
          color: "var(--mantine-color-body)",
        }}
        loaderProps={{ color: "teal", type: "bars", size: "lg" }}
      />
      {showEmptyState ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            height: CHART_HEIGHT,
            borderRadius: 8,
          }}
        >
          {!chartRendering ? (
            <Text c="dimmed">
              {allOutputsHidden
                ? "No outputs selected"
                : "No data found for this interval"}
            </Text>
          ) : null}
        </div>
      ) : (
        <LineChart
          tooltipProps={{
            position: {},
            content: (props) => {
              const { rawTimestamp, endTimestamp } = (props.payload?.[0]
                ?.payload ?? {}) as Partial<DataPoint>;
              return (
                <ChartTooltip
                  label={String(props.label ?? "")}
                  payload={withRecordedValues(
                    (props.payload || []) as unknown as TooltipItem[],
                    dataSeries.find(
                      (point) => point.rawTimestamp === rawTimestamp,
                    ),
                  )}
                  valueSuffix={valueSuffix}
                  aggregate={aggregate}
                  downsample={downsample ?? undefined}
                  rawTimestamp={rawTimestamp}
                  endTimestamp={endTimestamp}
                />
              );
            },
          }}
          accessibilityLayer={!isMobile}
          mt={12}
          ml={-28}
          curveType="linear"
          connectNulls={false}
          h={CHART_HEIGHT}
          withDots={false}
          lineProps={({ name }) => ({
            activeDot: <ActiveDot />,
            style: lineStyle(chartSeries, name),
          })}
          data={data}
          withLegend={false}
          withXAxis
          withYAxis
          tickLine="xy"
          xAxisProps={{
            tickMargin: -5,
            dataKey: "name",
            interval: "equidistantPreserveStart",
          }}
          yAxisProps={{
            padding: { top: 5 },
            type: "number",
            domain: [0, 100],
            tickFormatter: formatTickValue,
          }}
          dataKey="name"
          series={chartSeries ?? []}
        />
      )}
    </Box>
  );
}

/** Whether the values are levels of the outputs, rather than calculated from them. */
function isPercentage(aggregate: Aggregate = "avg") {
  return !isUnitlessAggregate(aggregate) && aggregate !== "stddev";
}

interface TooltipItem {
  name: string;
  color: string;
  value: string;
}

/** The items of the tooltip with the values as recorded, instead of the smoothed ones of the lines. */
function withRecordedValues(
  items: TooltipItem[],
  recorded: DataPoint | undefined,
): TooltipItem[] {
  return items.map((item) => ({
    ...item,
    value: String(recorded?.[item.name] ?? item.value),
  }));
}

interface ChartTooltipProps {
  label: string;
  payload: TooltipItem[] | undefined;
  valueSuffix: string;
  aggregate?: Aggregate | undefined;
  downsample: string | undefined;
  rawTimestamp: string | undefined;
  endTimestamp: string | undefined;
}

function ChartTooltip({
  label,
  payload,
  valueSuffix,
  aggregate,
  downsample,
  rawTimestamp,
  endTimestamp,
}: ChartTooltipProps) {
  if (!payload) return null;

  let headerText = label;
  if (
    downsample &&
    getDownsampleMinutes(downsample) > 1 &&
    rawTimestamp &&
    endTimestamp
  ) {
    headerText = `${formatDateForDisplay(rawTimestamp)} - ${formatDateForDisplay(endTimestamp)}`;
  }

  return (
    <Paper px="md" py="sm" withBorder shadow="md" radius="md" opacity="80%">
      <Text fw={500} mb={5}>
        {headerText}
      </Text>
      {payload.map((item) => (
        <Text key={String(item["name"])} c={item["color"]!} fz="sm">
          {String(item["name"])}: {formatNumberForDisplay(item["value"] ?? "")}
          {!isUnitlessAggregate(aggregate ?? "avg") ? valueSuffix : ""}
        </Text>
      ))}
    </Paper>
  );
}
