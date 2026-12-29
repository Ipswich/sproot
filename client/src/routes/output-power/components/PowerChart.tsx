import { BarChart, LineChart } from "@mantine/charts";
import {
  Box,
  Center,
  ColorSwatch,
  Group,
  LoadingOverlay,
  Paper,
  Text,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import type { OutputPowerMetric } from "@sproot/common/api/v2/QueryTypes";
import {
  formatDateForDisplay,
  formatTickValue,
} from "@sproot/common/utility/DisplayFormats";
import { memo, useMemo } from "react";
import ActiveDot from "../../common/ActiveDot";
import { CHART_HEIGHT } from "../../common/chartHeight";
import { lineStyle } from "../../common/lineHighlight";
import { isLineShown } from "../../common/lineVisibility";
import { type PowerPoint, lineKey } from "../powerData";
import type { PowerLine } from "../powerLines";
import { formatPowerValue } from "../powerMetrics";

interface PowerChartProps {
  metric: OutputPowerMetric;
  points: PowerPoint[];
  lines: PowerLine[];
  hiddenOutputs: string[];
  isLoading: boolean;
}

function PowerChart({
  metric,
  points,
  lines,
  hiddenOutputs,
  isLoading,
}: PowerChartProps) {
  const isMobile = useMediaQuery("(max-width: 768px)");
  const shown = useMemo(
    () => lines.filter((line) => isLineShown(line, hiddenOutputs)),
    [hiddenOutputs, lines],
  );
  const hasValues = points.some((point) =>
    shown.some(({ id }) => point[lineKey(id)] !== undefined),
  );
  const series = shown.map(({ id, color }) => ({
    id,
    name: lineKey(id),
    color,
  }));
  const chartProps = {
    data: points,
    dataKey: "name",
    series,
    h: CHART_HEIGHT,
    mt: 12,
    ml: -16,
    withLegend: false,
    tickLine: "xy" as const,
    accessibilityLayer: !isMobile,
    xAxisProps: {
      tickMargin: -5,
      interval: "equidistantPreserveStart" as const,
    },
    yAxisProps: {
      padding: { top: 5 },
      type: "number" as const,
      domain: (metric === "volts" ? ["auto", "auto"] : [0, "auto"]) as [
        number | "auto",
        "auto",
      ],
      tickFormatter: formatTickValue,
    },
    tooltipProps: {
      position: {},
      content: ({
        payload,
      }: {
        payload?: readonly { payload?: PowerPoint }[];
      }) => (
        <PowerTooltip
          point={payload?.[0]?.payload}
          lines={shown}
          metric={metric}
        />
      ),
    },
  };

  return (
    <Box pos="relative">
      <LoadingOverlay
        style={{ height: "100%", pointerEvents: "none" }}
        visible={isLoading}
        zIndex={90}
        overlayProps={{
          backgroundOpacity: 0.92,
          color: "var(--mantine-color-body)",
        }}
        loaderProps={{ color: "teal", type: "bars", size: "lg" }}
      />
      {!hasValues ? (
        <Center h={CHART_HEIGHT}>
          {isLoading ? null : (
            <Text c="dimmed">
              {lines.length > 0 && shown.length === 0
                ? "No outputs selected"
                : "No data found for this interval"}
            </Text>
          )}
        </Center>
      ) : metric === "energy" ? (
        <BarChart
          {...chartProps}
          type="stacked"
          tooltipProps={{
            ...chartProps.tooltipProps,
            cursor: { fill: "var(--mantine-color-default-hover)" },
          }}
          maxBarWidth={48}
          barProps={({ name }) => ({
            style: {
              fillOpacity: lineStyle(series, name).strokeOpacity,
              strokeOpacity: 1,
              transition: "fill-opacity 120ms",
            },
            stroke: "var(--mantine-color-body)",
            strokeWidth: 1,
          })}
        />
      ) : (
        <LineChart
          {...chartProps}
          curveType="linear"
          connectNulls={false}
          withDots={false}
          lineProps={({ name }) => ({
            activeDot: <ActiveDot />,
            style: lineStyle(series, name),
          })}
        />
      )}
    </Box>
  );
}

export default memo(PowerChart);

function PowerTooltip({
  point,
  lines,
  metric,
}: {
  point: PowerPoint | undefined;
  lines: PowerLine[];
  metric: OutputPowerMetric;
}) {
  if (!point) {
    return null;
  }
  const times = [point.start, point.end].map((time) =>
    formatDateForDisplay(new Date(time)),
  );
  const recorded = lines.filter(({ id }) => point[lineKey(id)] !== undefined);
  const total = recorded.reduce(
    (sum, { id }) => sum + Number(point[lineKey(id)]),
    0,
  );
  return (
    <Paper px="md" py="sm" withBorder shadow="md" radius="md" opacity="90%">
      <Text fw={500} mb={5}>
        {point.end - point.start > 60_000 ? times.join(" - ") : times[0]}
      </Text>
      {recorded.map(({ id, name, color }) => (
        <Group key={id} gap={6} wrap="nowrap">
          <ColorSwatch color={color} size={10} withShadow={false} />
          <Text fz="sm">
            {name}: {formatPowerValue(Number(point[lineKey(id)]), metric)}
          </Text>
        </Group>
      ))}
      {metric === "energy" && recorded.length > 1 ? (
        <Text fz="sm" fw={500} mt={5}>
          Total: {formatPowerValue(total, metric)}
        </Text>
      ) : null}
    </Paper>
  );
}
