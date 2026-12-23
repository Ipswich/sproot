import { CompositeChart } from "@mantine/charts";
import { Box, Group, Paper, Stack, Text } from "@mantine/core";
import { describeValue } from "./outputLevelForm";

const NOW_COLOR = "var(--mantine-color-blue-5)";
const CURVE_COLOR = "var(--mantine-color-gray-5)";
const OUTPUT_COLOR = "var(--mantine-color-teal-6)";
const THRESHOLD_COLOR = "var(--mantine-color-orange-6)";

export interface LevelAxis {
  /** The field of the data along the axis. */
  dataKey: string;
  domain: number[];
  ticks: number[];
  /** A place on the axis as the tooltip shows it. */
  describe: (place: number) => string;
  describeTick: (place: number) => string;
  /** Where to draw the line for the current state, or null for none. */
  now: number | null;
}

interface LevelChartProps {
  /** Has the axis' field, `output` and `curve` in each row, and `band` for the levels the output can be between. */
  data: Record<string, number | number[]>[];
  axis: LevelAxis;
  isPwm: boolean;
  /** The level of the curve that turns on an output that is not PWM. Without it, only on and off are shown. */
  turnsOnAt?: number | null;
  /** What to call the curve when the output leaves it. */
  curveLabel: string;
  nowLabel: string;
  isStepped?: boolean;
}

/** Draws the level of an output, and that of its curve where the two differ. An output that is on is at the top. */
export default function LevelChart({
  data,
  axis,
  isPwm,
  turnsOnAt = null,
  curveLabel,
  nowLabel,
  isStepped = false,
}: LevelChartProps) {
  const showsPercent = isPwm || turnsOnAt != null;
  const showsCurve = isPwm
    ? data.some(({ curve, output }) => curve !== output)
    : turnsOnAt != null;
  const series = [
    ...(showsCurve
      ? [
          {
            name: "curve",
            label: curveLabel,
            color: CURVE_COLOR,
            strokeDasharray: "4 4",
          },
        ]
      : []),
    {
      name: "output",
      label: "Output",
      color: OUTPUT_COLOR,
    },
  ];

  return (
    <Stack gap={4}>
      <Group style={{ columnGap: 16, rowGap: 0 }}>
        <SeriesKey color={NOW_COLOR} label={nowLabel} />
        {showsCurve
          ? series.map(({ name, label, color }) => (
              <SeriesKey key={name} color={color} label={label} />
            ))
          : null}
        {turnsOnAt == null ? null : (
          <SeriesKey
            color={THRESHOLD_COLOR}
            label={`On at ${turnsOnAt}% or more`}
          />
        )}
      </Group>
      <CompositeChart
        h={200}
        data={data}
        dataKey={axis.dataKey}
        series={[
          ...(data[0]?.["band"] == null
            ? []
            : [{ name: "band", color: OUTPUT_COLOR, type: "area" as const }]),
          ...series.map((line) => ({ ...line, type: "line" as const })),
        ]}
        curveType="linear"
        withDots={false}
        lineProps={({ name }) => ({
          activeDot: { r: 5, strokeWidth: 0 },
          type: isStepped && name === "output" ? "stepAfter" : "linear",
        })}
        areaProps={{ stroke: "none" }}
        withLegend={false}
        gridProps={{ stroke: "var(--mantine-color-default-border)" }}
        composedChartProps={{
          margin: { top: 8, right: 28, bottom: 0, left: 0 },
        }}
        xAxisProps={{
          type: "number",
          domain: axis.domain,
          ticks: axis.ticks,
          interval: 0,
          tickFormatter: axis.describeTick,
        }}
        yAxisProps={{
          width: 52,
          domain: [0, 100],
          ticks: showsPercent ? [0, 25, 50, 75, 100] : [0, 100],
          interval: 0,
          tickFormatter: (level: number) => describeValue(level, showsPercent),
        }}
        tooltipProps={{
          position: {},
          content: ({ active, label, payload }) =>
            active && payload?.length ? (
              <Paper px="sm" py="xs" withBorder shadow="md" radius="md">
                <Text fw={500} size="sm">
                  {axis.describe(Number(label))}
                </Text>
                {series.map(({ name, label, color }) => (
                  <SeriesKey
                    key={name}
                    color={color}
                    label={`${label}: ${describeValue(Number(payload[0]!.payload[name]), isPwm || name === "curve")}`}
                  />
                ))}
              </Paper>
            ) : null,
        }}
        referenceLines={[
          ...(axis.now == null ? [] : [{ x: axis.now, color: NOW_COLOR }]),
          ...(turnsOnAt == null
            ? []
            : [{ y: turnsOnAt, color: THRESHOLD_COLOR }]),
        ]}
      />
    </Stack>
  );
}

function SeriesKey({ color, label }: { color: string; label: string }) {
  return (
    <Group gap={6} wrap="nowrap">
      <Box w={12} h={3} bg={color} style={{ borderRadius: 2 }} />
      <Text size="sm">{label}</Text>
    </Group>
  );
}
