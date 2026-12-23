import { Button, Group, Stack, Text } from "@mantine/core";
import {
  MAX_CURVE_POINTS,
  MIN_CURVE_POINTS,
} from "@sproot/common/automation/OutputCurve";
import { IconPlus } from "@tabler/icons-react";
import { useMemo } from "react";
import { useEventTimes } from "../../common/useSolarLunarTimes";
import Reveal from "../../../components/Reveal";
import ChartPlaceholder from "./ChartPlaceholder";
import CurvePointRow from "./CurvePointRow";
import CurvePreview from "./CurvePreview";
import PointEventDetails from "./PointEventDetails";
import PointTimeField from "./PointTimeField";
import RangeFields from "./RangeFields";
import SwitchingHint from "./SwitchingHint";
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
        <ChartPlaceholder />
      )}
      {isPwm ? null : (
        <RangeFields range={range} onChange={onRangeChange} isPwm={false} />
      )}
      <SwitchingHint
        curve={curve}
        range={outputRange}
        isVaried={outputVariation != null}
        isPwm={isPwm}
      />
      <Group gap="xs">
        <Text size="sm" c="dimmed">
          Shape:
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

      <Reveal
        expanded={curve != null && points.length - leftOut < MIN_CURVE_POINTS}
      >
        <Text size="sm" c="orange">
          Fewer than two points happen today, so the curve is at 0%.
        </Text>
      </Reveal>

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
            <PointEventDetails
              event={eventsToday[index]}
              offsetMinutes={point.offsetMinutes}
              onOffsetChange={(offsetMinutes) =>
                updatePoint(point.key, { offsetMinutes })
              }
              offsetError={errors[index]?.offset}
            />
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
      {isPwm ? (
        <RangeFields range={range} onChange={onRangeChange} isPwm />
      ) : null}
    </Stack>
  );
}
