import { LineChart } from "@mantine/charts";
import { Box, Group, Paper, Stack, Text } from "@mantine/core";
import { useInterval } from "@mantine/hooks";
import {
  evaluateOutputCurve,
  type OutputCurve,
} from "@sproot/common/automation/OutputCurve";
import {
  applyOutputRange,
  type OutputRange,
} from "@sproot/common/automation/OutputRange";
import {
  applyOutputVariation,
  type OutputVariation,
} from "@sproot/common/automation/OutputVariation";
import type { EventTimes } from "@sproot/common/automation/TimeConditionTimePoints";
import { useMemo, useState } from "react";
import { formatTimeOfDay } from "../../common/timeExpression";
import {
  describeMinutes,
  describeValue,
  isFasterThanTimeout,
  previewCurve,
} from "./outputLevelForm";

const HOUR_TICKS = [0, 6, 12, 18, 24].map((hours) => hours * 60);
const NOW_COLOR = "var(--mantine-color-blue-5)";
const CURVE_COLOR = "var(--mantine-color-gray-5)";
const OUTPUT_COLOR = "var(--mantine-color-teal-6)";

interface CurvePreviewProps {
  curve: OutputCurve;
  /** What to call the curve when the output leaves it. */
  curveLabel?: string;
  variation: OutputVariation | null;
  range: OutputRange | null;
  isPwm: boolean;
  timeoutSeconds: number;
  /** When solar and lunar events are today, or null when that is not known. */
  eventTimes: EventTimes | null;
}

/** What a curve does to an output over 24 hours, with the current time and value. */
export default function CurvePreview({
  curve,
  curveLabel = "Curve",
  variation,
  range,
  isPwm,
  timeoutSeconds,
  eventTimes,
}: CurvePreviewProps) {
  const [now, setNow] = useState(() => new Date());
  useInterval(() => setNow(new Date()), 30000, { autoInvoke: true });

  const today = new Date(now).setHours(0, 0, 0, 0);
  const data = useMemo(
    () =>
      previewCurve(curve, {
        isPwm,
        range,
        variation,
        day: new Date(today),
        timeoutSeconds,
        eventTimes,
      }),
    [curve, isPwm, range, variation, today, timeoutSeconds, eventTimes],
  );
  const levelNow = applyOutputRange(
    applyOutputVariation(
      evaluateOutputCurve(curve, now, eventTimes ?? {}),
      variation,
      now,
    ),
    range,
  );
  const movesInSteps =
    isPwm && data.some(({ requested, output }) => requested !== output);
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
      ...(movesInSteps || !isPwm ? { curveType: "stepAfter" as const } : {}),
    },
  ];

  return (
    <Stack gap={4}>
      <Group style={{ columnGap: 16, rowGap: 0 }}>
        <SeriesKey
          color={NOW_COLOR}
          label={`Now, at ${formatTimeOfDay(now)}: ${describeValue(levelNow, isPwm)}`}
        />
        {leavesCurve
          ? series.map(({ name, label, color }) => (
              <SeriesKey key={name} color={color} label={label} />
            ))
          : null}
      </Group>
      <LineChart
        h={200}
        data={data}
        dataKey="minutes"
        series={series}
        curveType="linear"
        withDots={false}
        lineProps={{ activeDot: { r: 5, strokeWidth: 0 } }}
        withLegend={false}
        gridProps={{ stroke: "var(--mantine-color-default-border)" }}
        lineChartProps={{ margin: { top: 8, right: 28, bottom: 0, left: 0 } }}
        xAxisProps={{
          type: "number",
          domain: [0, 24 * 60],
          ticks: HOUR_TICKS,
          interval: 0,
          tickFormatter: (minutes: number) =>
            describeMinutes(minutes).replace(":00", ""),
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
                  {describeMinutes(Number(label))}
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
        referenceLines={[
          { x: now.getHours() * 60 + now.getMinutes(), color: NOW_COLOR },
        ]}
      />
      <Text size="xs" c="dimmed">
        Shows a day on which the automation is active throughout.
        {movesInSteps
          ? " The output moves in steps because of its automation timeout."
          : null}
        {variation
          ? " It shows today: the random changes are different every day."
          : null}
      </Text>
      {variation && isFasterThanTimeout(variation, timeoutSeconds) ? (
        <Text size="xs" c="orange">
          Some random changes are shorter than this output's automation timeout,
          so it can miss them or hold them for longer.
        </Text>
      ) : null}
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
