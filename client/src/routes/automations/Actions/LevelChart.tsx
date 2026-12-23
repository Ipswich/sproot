import { LineChart } from "@mantine/charts";
import { Box, Group, Paper, Stack, Text } from "@mantine/core";
import { describeValue } from "./outputLevelForm";

const NOW_COLOR = "var(--mantine-color-blue-5)";
const CURVE_COLOR = "var(--mantine-color-gray-5)";
const OUTPUT_COLOR = "var(--mantine-color-teal-6)";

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
  /** Has the axis' field, `output` and `curve` in each row. */
  data: Record<string, number>[];
  axis: LevelAxis;
  isPwm: boolean;
  /** What to call the curve when the output leaves it. */
  curveLabel: string;
  nowLabel: string;
  isStepped?: boolean;
}

/** Draws the level of an output, and that of its curve where the two differ. */
export default function LevelChart({
  data,
  axis,
  isPwm,
  curveLabel,
  nowLabel,
  isStepped = false,
}: LevelChartProps) {
  const leavesCurve =
    isPwm && data.some(({ curve, output }) => curve !== output);
  const series = [
    ...(leavesCurve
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
      ...(isStepped ? { curveType: "stepAfter" as const } : {}),
    },
  ];

  return (
    <Stack gap={4}>
      <Group style={{ columnGap: 16, rowGap: 0 }}>
        <SeriesKey color={NOW_COLOR} label={nowLabel} />
        {leavesCurve
          ? series.map(({ name, label, color }) => (
              <SeriesKey key={name} color={color} label={label} />
            ))
          : null}
      </Group>
      <LineChart
        h={200}
        data={data}
        dataKey={axis.dataKey}
        series={series}
        curveType="linear"
        withDots={false}
        lineProps={{ activeDot: { r: 5, strokeWidth: 0 } }}
        withLegend={false}
        gridProps={{ stroke: "var(--mantine-color-default-border)" }}
        lineChartProps={{ margin: { top: 8, right: 28, bottom: 0, left: 0 } }}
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
          ticks: isPwm ? [0, 25, 50, 75, 100] : [0, 100],
          interval: 0,
          tickFormatter: (level: number) => describeValue(level, isPwm),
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
                    label={`${label}: ${describeValue(Number(payload[0]!.payload[name]), isPwm)}`}
                  />
                ))}
              </Paper>
            ) : null,
        }}
        referenceLines={
          axis.now == null ? [] : [{ x: axis.now, color: NOW_COLOR }]
        }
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
