import { Stack, Text } from "@mantine/core";
import {
  evaluateOutputCurve,
  secondsOfCycle,
  type TimedCurve,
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
import { useEffect, useMemo, useState } from "react";
import { formatTimeOfDay } from "../../common/timeExpression";
import LevelChart from "./LevelChart";
import {
  cycleStart,
  describeDuration,
  describeMinutes,
  describeValue,
  isFasterThanTimeout,
  isTooShortForTimeout,
  PREVIEW_CYCLES,
  previewCurve,
} from "./outputLevelForm";

const HOUR_TICKS = [0, 6, 12, 18, 24].map((hours) => hours * 60);

interface CurvePreviewProps {
  curve: TimedCurve;
  /** What to call the curve when the output leaves it. */
  curveLabel?: string;
  variation: OutputVariation | null;
  range: OutputRange | null;
  isPwm: boolean;
  timeoutSeconds: number;
  /** When solar and lunar events are today, or null when that is not known. */
  eventTimes: EventTimes | null;
}

/** What a curve does to an output over 24 hours or a few cycles, with the current time and value. */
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
  const cycle = curve.input === "cycle" ? curve : null;
  const refreshSeconds = Math.min(
    30,
    Math.ceil((cycle?.everySeconds ?? 1800) / 60),
  );
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), refreshSeconds * 1000);
    return () => clearInterval(timer);
  }, [refreshSeconds]);

  const start = cycle
    ? cycleStart(cycle, now)
    : new Date(now).setHours(0, 0, 0, 0);
  const data = useMemo(
    () =>
      previewCurve(curve, {
        isPwm,
        range,
        variation,
        now: new Date(start),
        timeoutSeconds,
        eventTimes,
      }),
    [curve, isPwm, range, variation, start, timeoutSeconds, eventTimes],
  );
  const axis = cycle
    ? {
        domain: [0, (PREVIEW_CYCLES * cycle.everySeconds) / 60],
        ticks: Array.from(
          { length: PREVIEW_CYCLES + 1 },
          (_, index) => (index * cycle.everySeconds) / 60,
        ),
        dataKey: "minutes",
        describe: (minutes: number) => describeDuration(minutes * 60),
        describeTick: (minutes: number) => describeDuration(minutes * 60),
        now: secondsOfCycle(cycle, now) / 60,
      }
    : {
        domain: [0, 24 * 60],
        ticks: HOUR_TICKS,
        dataKey: "minutes",
        describe: describeMinutes,
        describeTick: (minutes: number) =>
          describeMinutes(minutes).replace(":00", ""),
        now: now.getHours() * 60 + now.getMinutes(),
      };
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

  return (
    <Stack gap={4}>
      <LevelChart
        data={data}
        axis={axis}
        isPwm={isPwm}
        curveLabel={curveLabel}
        nowLabel={`Now, at ${formatTimeOfDay(now)}: ${describeValue(levelNow, isPwm)}`}
        isStepped={movesInSteps || !isPwm}
      />
      <Text size="xs" c="dimmed">
        {cycle
          ? `Shows ${PREVIEW_CYCLES} cycles while the automation is active.`
          : "Shows a day on which the automation is active throughout."}
        {movesInSteps
          ? " The output moves in steps because of its automation timeout."
          : null}
        {variation
          ? cycle
            ? " It starts with the current cycle: the random changes are different every time."
            : " It shows today: the random changes are different every day."
          : null}
      </Text>
      {cycle && isTooShortForTimeout(cycle, timeoutSeconds) ? (
        <Text size="xs" c="orange">
          {`This output changes at most every ${describeDuration(timeoutSeconds)} because of its automation timeout, so it can't follow a cycle this short well.`}
        </Text>
      ) : null}
      {variation && isFasterThanTimeout(variation, timeoutSeconds) ? (
        <Text size="xs" c="orange">
          Some random changes are shorter than this output's automation timeout,
          so it can miss them or hold them for longer.
        </Text>
      ) : null}
    </Stack>
  );
}
