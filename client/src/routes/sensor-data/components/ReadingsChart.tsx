import type { Aggregate } from "@sproot/common/api/v2/Schemas";
import { LineChart } from "@mantine/charts";
import { Box, LoadingOverlay, Paper, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import {
  formatDecimalReadingForDisplay,
  formatNumberForDisplay,
} from "@sproot/common/utility/DisplayFormats";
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
import { getReadingsTicks } from "./readingsScale";

export interface ReadingsChartProps {
  dataSeries: DataSeries;
  chartSeries: ChartSeries[];
  readingType: string;
  chartRendering: boolean;
  showEmptyState?: boolean;
  showReferenceLines?: boolean;
  allSensorsHidden?: boolean;
  units?: string;
  aggregate?: Aggregate;
  downsample?: string;
}

export default function ReadingsChart({
  dataSeries,
  chartSeries,
  chartRendering,
  showEmptyState,
  showReferenceLines,
  allSensorsHidden,
  units,
  aggregate,
  downsample,
}: ReadingsChartProps) {
  const stats = useMemo(() => getSeriesStats(dataSeries), [dataSeries]);
  const ticks = useMemo(
    () => (stats ? getReadingsTicks(stats.min, stats.max) : null),
    [stats],
  );
  const data = useMemo(
    () =>
      dataSeries.map((dataPoint) => {
        const rest = { ...dataPoint };
        delete rest.units;
        return rest;
      }),
    [dataSeries],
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
              {allSensorsHidden
                ? "No sensors selected"
                : "No data found for this interval"}
            </Text>
          ) : null}
        </div>
      ) : (
        <Box>
          <LineChart
            tooltipProps={{
              position: {},
              content: (props) => {
                const { rawTimestamp, endTimestamp } = (props.payload?.[0]
                  ?.payload ?? {}) as Partial<DataPoint>;
                return (
                  <ChartTooltip
                    label={String(props.label ?? "")}
                    payload={
                      (props.payload || []) as unknown as {
                        name: string;
                        color: string;
                        value: string;
                      }[]
                    }
                    units={units || ""}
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
            data={data}
            withLegend={false}
            withDots={false}
            lineProps={({ name }) => ({
              activeDot: <ActiveDot />,
              style: lineStyle(chartSeries, name),
            })}
            withYAxis
            tickLine="xy"
            xAxisProps={{
              dataKey: "name",
              interval: "equidistantPreserveStart",
            }}
            yAxisProps={{
              tickMargin: -5,
              allowDataOverflow: true,
              padding: { top: 5 },
              type: "number",
              domain: ticks ? [ticks[0]!, ticks.at(-1)!] : ["auto", "auto"],
              ...(ticks ? { ticks } : {}),
              tickFormatter: formatTickValue,
            }}
            referenceLines={
              showReferenceLines && stats
                ? [
                    {
                      y: stats.avg,
                      label: `Average: ${formatDecimalReadingForDisplay(String(stats.avg))} ${stats.units || units || ""}`,
                      color: "red",
                      ifOverflow: "extendDomain",
                      labelPosition: "insideTopLeft",
                    },
                    {
                      y: stats.min,
                      label: `Min: ${formatDecimalReadingForDisplay(String(stats.min))} ${stats.units || units || ""}`,
                      color: "blue",
                      ifOverflow: "extendDomain",
                      labelPosition: "insideBottomLeft",
                    },
                    {
                      y: stats.max,
                      label: `Max: ${formatDecimalReadingForDisplay(String(stats.max))} ${stats.units || units || ""}`,
                      color: "green",
                      ifOverflow: "extendDomain",
                      labelPosition: "insideTopLeft",
                    },
                  ]
                : []
            }
            dataKey="name"
            series={chartSeries}
          />
        </Box>
      )}
    </Box>
  );
}

interface ChartTooltipProps {
  label: string;
  payload: { name: string; color: string; value: string }[] | undefined;
  units: string;
  aggregate?: Aggregate | undefined;
  downsample: string | undefined;
  rawTimestamp: string | undefined;
  endTimestamp: string | undefined;
}

function ChartTooltip({
  label,
  payload,
  units,
  aggregate,
  downsample,
  rawTimestamp,
  endTimestamp,
}: ChartTooltipProps) {
  if (!payload) {
    return null;
  }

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
        <Text
          key={String(item["name"])}
          c={String(item["color"] ?? "")}
          fz="sm"
        >
          {String(item["name"])}: {formatNumberForDisplay(item["value"] ?? "")}
          {!isUnitlessAggregate(aggregate ?? "avg") && units ? ` ${units}` : ""}
        </Text>
      ))}
    </Paper>
  );
}

function getSeriesStats(dataSeries: DataSeries) {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let total = 0;
  let count = 0;
  let detectedUnits = "";

  for (const dataPoint of dataSeries) {
    if (!detectedUnits && typeof dataPoint.units === "string") {
      detectedUnits = dataPoint.units;
    }

    for (const [key, value] of Object.entries(dataPoint)) {
      if (key === "name" || key === "units" || typeof value !== "number") {
        continue;
      }

      if (value < min) {
        min = value;
      }
      if (value > max) {
        max = value;
      }

      total += value;
      count++;
    }
  }

  if (count === 0) {
    return null;
  }

  return {
    avg: total / count,
    min,
    max,
    units: detectedUnits,
  };
}
