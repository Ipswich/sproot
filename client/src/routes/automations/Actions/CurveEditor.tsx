import {
  ActionIcon,
  Button,
  Group,
  NumberInput,
  Paper,
  Select,
  Stack,
  Text,
} from "@mantine/core";
import { TimeInput } from "@mantine/dates";
import {
  MAX_CURVE_POINTS,
  type CurveTransition,
} from "@sproot/common/automation/OutputCurve";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useMemo } from "react";
import CurvePreview from "./CurvePreview";
import RangeFields from "./RangeFields";
import {
  addPoint,
  canRemovePoint,
  isRangeValid,
  CURVE_PRESET_LABELS,
  peakOf,
  pointErrors,
  presetPoints,
  toCurve,
  toRange,
  type CurvePointValues,
  type CurvePreset,
  type RangeValues,
} from "./outputLevelForm";

const TRANSITION_OPTIONS: { value: CurveTransition; label: string }[] = [
  { value: "step", label: "Hold, then jump" },
  { value: "linear", label: "Change evenly" },
  { value: "smooth", label: "Start and end gently" },
  { value: "easeOut", label: "Start fast, end gently" },
  { value: "easeIn", label: "Start gently, end fast" },
];

interface CurveEditorProps {
  points: CurvePointValues[];
  onChange: (points: CurvePointValues[]) => void;
  range: RangeValues;
  onRangeChange: (range: RangeValues) => void;
  isPwm: boolean;
  timeoutSeconds: number;
}

/** Edits the points and range of a daily curve, next to a preview of the day. */
export default function CurveEditor({
  points,
  onChange,
  range,
  onRangeChange,
  isPwm,
  timeoutSeconds,
}: CurveEditorProps) {
  const curve = useMemo(() => toCurve(points), [points]);
  const outputRange = useMemo(() => toRange(range, isPwm), [range, isPwm]);
  const errors = pointErrors(points);
  const updatePoint = (key: number, changes: Partial<CurvePointValues>) =>
    onChange(
      points.map((point) =>
        point.key === key ? { ...point, ...changes } : point,
      ),
    );

  return (
    <Stack gap="sm">
      <Group gap="xs">
        <Text size="sm" c="dimmed">
          Start from
        </Text>
        {Object.entries(CURVE_PRESET_LABELS).map(([preset, label]) => (
          <Button
            key={preset}
            size="compact-sm"
            variant="light"
            onClick={() =>
              onChange(presetPoints(preset as CurvePreset, peakOf(points)))
            }
          >
            {label}
          </Button>
        ))}
      </Group>

      {curve && isRangeValid(range) ? (
        <CurvePreview
          curve={curve}
          range={outputRange}
          isPwm={isPwm}
          timeoutSeconds={timeoutSeconds}
        />
      ) : (
        <Text size="sm" c="dimmed">
          Complete the fields below to see the curve.
        </Text>
      )}

      {points.map((point, index) => (
        <Paper
          key={point.key}
          withBorder
          radius="md"
          p="xs"
          role="group"
          aria-label={`Point ${index + 1}`}
        >
          <Group gap="xs" align="flex-start">
            <TimeInput
              label="At"
              style={{ flex: "1 1 110px" }}
              value={point.time}
              onChange={(event) =>
                updatePoint(point.key, { time: event.currentTarget.value })
              }
              error={errors[index]?.time}
            />
            <NumberInput
              label="Level"
              style={{ flex: "1 1 80px" }}
              min={0}
              max={100}
              clampBehavior="strict"
              allowDecimal={false}
              allowNegative={false}
              suffix="%"
              value={point.level}
              onChange={(level) =>
                updatePoint(point.key, {
                  level: typeof level === "number" ? level : "",
                })
              }
              error={errors[index]?.level}
            />
            <Select
              label="Until the next point"
              rightSectionWidth={24}
              styles={{ input: { paddingInlineStart: 8 } }}
              style={{ flex: "2 1 180px" }}
              allowDeselect={false}
              data={TRANSITION_OPTIONS}
              value={point.transition}
              onChange={(transition) =>
                updatePoint(point.key, {
                  transition: transition as CurveTransition,
                })
              }
            />
            <ActionIcon
              mt={25}
              size="lg"
              variant="light"
              color="red"
              aria-label={`Remove point ${index + 1}`}
              disabled={!canRemovePoint(points)}
              onClick={() =>
                onChange(points.filter(({ key }) => key !== point.key))
              }
            >
              <IconTrash size={16} />
            </ActionIcon>
          </Group>
        </Paper>
      ))}

      <Button
        variant="light"
        leftSection={<IconPlus size={16} />}
        disabled={curve == null || points.length >= MAX_CURVE_POINTS}
        onClick={() => onChange(addPoint(points))}
      >
        Add point
      </Button>

      <RangeFields range={range} onChange={onRangeChange} isPwm={isPwm} />
    </Stack>
  );
}
