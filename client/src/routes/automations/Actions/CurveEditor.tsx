import { Button, Group, Stack, Text } from "@mantine/core";
import {
  MAX_CURVE_POINTS,
  MIN_CURVE_POINTS,
} from "@sproot/common/automation/OutputCurve";
import { IconPlus } from "@tabler/icons-react";
import { useMemo } from "react";
import { useEventTimes } from "../../common/useSolarLunarTimes";
import CurvePointRow from "./CurvePointRow";
import CurvePreview from "./CurvePreview";
import PointTimeField from "./PointTimeField";
import RangeFields from "./RangeFields";
import VariationFields from "./VariationFields";
import {
  addPoint,
  canRemovePoint,
  isRangeValid,
  isVariationValid,
  CURVE_PRESET_LABELS,
  describeEventToday,
  peakOf,
  pointErrors,
  presetPoints,
  toCurve,
  toRange,
  toVariation,
  type CurvePointValues,
  type CurvePreset,
  type RangeValues,
  type VariationValues,
} from "./outputLevelForm";

interface CurveEditorProps {
  points: CurvePointValues[];
  onChange: (points: CurvePointValues[]) => void;
  range: RangeValues;
  onRangeChange: (range: RangeValues) => void;
  variation: VariationValues;
  onVariationChange: (variation: VariationValues) => void;
  isPwm: boolean;
  timeoutSeconds: number;
}

/** Edits the points, random changes and range of a daily curve, next to a preview of the day. */
export default function CurveEditor({
  points,
  onChange,
  range,
  onRangeChange,
  variation,
  onVariationChange,
  isPwm,
  timeoutSeconds,
}: CurveEditorProps) {
  const curve = useMemo(() => toCurve(points), [points]);
  const outputRange = useMemo(() => toRange(range, isPwm), [range, isPwm]);
  const outputVariation = useMemo(() => toVariation(variation), [variation]);
  const errors = pointErrors(points);
  const eventTimes = useEventTimes();
  const eventsToday = points.map((point) =>
    describeEventToday(point, eventTimes),
  );
  const leftOut = eventsToday.filter((event) => event?.isSkipped).length;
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
            disabled={preset === "daylight" && eventTimes == null}
            onClick={() =>
              onChange(presetPoints(preset as CurvePreset, peakOf(points)))
            }
          >
            {label}
          </Button>
        ))}
      </Group>
      {eventTimes == null ? (
        <Text size="xs" c="dimmed">
          To use sunrise, sunset and other events, set the latitude and
          longitude in the application settings.
        </Text>
      ) : null}

      {curve && isRangeValid(range) && isVariationValid(variation) ? (
        <CurvePreview
          curve={curve}
          variation={outputVariation}
          range={outputRange}
          isPwm={isPwm}
          timeoutSeconds={timeoutSeconds}
          eventTimes={eventTimes}
        />
      ) : (
        <Text size="sm" c="dimmed">
          Complete the fields below to see the curve.
        </Text>
      )}

      {curve && points.length - leftOut < MIN_CURVE_POINTS ? (
        <Text size="sm" c="orange">
          Fewer than two points happen today, so the curve is at 0%.
        </Text>
      ) : null}

      {points.map((point, index) => (
        <CurvePointRow
          key={point.key}
          number={index + 1}
          level={point.level}
          levelError={errors[index]?.level}
          transition={point.transition}
          onChange={(changes) => updatePoint(point.key, changes)}
          onRemove={
            canRemovePoint(points)
              ? () => onChange(points.filter(({ key }) => key !== point.key))
              : undefined
          }
          footer={
            eventsToday[index] ? (
              <Text
                mt={4}
                size="xs"
                c={eventsToday[index].isSkipped ? "orange" : "dimmed"}
              >
                {eventsToday[index].text}
              </Text>
            ) : null
          }
        >
          <PointTimeField
            point={point}
            onChange={(changed) => updatePoint(point.key, changed)}
            errors={errors[index]}
            eventTimes={eventTimes}
          />
        </CurvePointRow>
      ))}

      <Button
        variant="light"
        leftSection={<IconPlus size={16} />}
        disabled={curve == null || points.length >= MAX_CURVE_POINTS}
        onClick={() => onChange(addPoint(points, eventTimes ?? {}))}
      >
        Add point
      </Button>

      <VariationFields variation={variation} onChange={onVariationChange} />
      <RangeFields range={range} onChange={onRangeChange} isPwm={isPwm} />
    </Stack>
  );
}
