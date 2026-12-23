import { Button, Group, NumberInput, Stack, Text } from "@mantine/core";
import {
  MAX_CURVE_POINTS,
  MAX_CYCLE_SECONDS,
  MIN_CYCLE_SECONDS,
} from "@sproot/common/automation/OutputCurve";
import { IconPlus } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import ChartPlaceholder from "./ChartPlaceholder";
import CurvePointRow from "./CurvePointRow";
import CurvePreview from "./CurvePreview";
import DurationSecondsInput from "./DurationSecondsInput";
import {
  addCyclePoint,
  canRemovePoint,
  CYCLE_PRESET_LABELS,
  cyclePointErrors,
  isRangeValid,
  isVariationValid,
  peakOf,
  presetCyclePoints,
  secondsInCycle,
  toCycle,
  toRange,
  toVariation,
  type CyclePointValues,
  type CyclePreset,
  type CycleValues,
  type RangeValues,
  type VariationValues,
} from "./outputLevelForm";
import RangeFields from "./RangeFields";
import SwitchingHint from "./SwitchingHint";
import VariationFields from "./VariationFields";

/** Points of a cycle at least this long are entered in minutes, and those of a shorter one in seconds. */
const MINUTES_FROM_SECONDS = 600;

interface CycleEditorProps {
  cycle: CycleValues;
  onChange: (cycle: CycleValues) => void;
  range: RangeValues;
  onRangeChange: (range: RangeValues) => void;
  variation: VariationValues;
  onVariationChange: (variation: VariationValues) => void;
  isPwm: boolean;
  timeoutSeconds: number;
}

/** Edits the length, points, random changes and range of a cycle, below a preview. */
export default function CycleEditor({
  cycle,
  onChange,
  range,
  onRangeChange,
  variation,
  onVariationChange,
  isPwm,
  timeoutSeconds,
}: CycleEditorProps) {
  const { everySeconds, points } = cycle;
  const curve = useMemo(() => toCycle(cycle), [cycle]);
  const outputRange = useMemo(() => toRange(range, isPwm), [range, isPwm]);
  const outputVariation = useMemo(() => toVariation(variation), [variation]);
  const errors = cyclePointErrors(cycle);
  const setPoints = (next: CyclePointValues[]) =>
    onChange({ ...cycle, points: next });
  const updatePoint = (key: number, changes: Partial<CyclePointValues>) =>
    setPoints(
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
          eventTimes={null}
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
        {Object.entries(CYCLE_PRESET_LABELS).map(([preset, label]) => (
          <Button
            key={preset}
            size="compact-sm"
            variant="light"
            onClick={() =>
              setPoints(
                presetCyclePoints(preset as CyclePreset, peakOf(points), isPwm),
              )
            }
          >
            {label}
          </Button>
        ))}
      </Group>
      <DurationSecondsInput
        label="Repeats every"
        value={everySeconds}
        onChange={(seconds) => onChange({ ...cycle, everySeconds: seconds })}
        minSeconds={1}
        maxSeconds={MAX_CYCLE_SECONDS}
        error={
          everySeconds < MIN_CYCLE_SECONDS
            ? `At least ${MIN_CYCLE_SECONDS} seconds`
            : null
        }
      />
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
              ? () => setPoints(points.filter(({ key }) => key !== point.key))
              : undefined
          }
        >
          <PlaceInCycleInput
            seconds={secondsInCycle(point, everySeconds)}
            onChange={(seconds) =>
              updatePoint(point.key, { position: seconds / everySeconds })
            }
            isInMinutes={everySeconds >= MINUTES_FROM_SECONDS}
            error={errors[index]?.place}
          />
        </CurvePointRow>
      ))}

      <Button
        variant="light"
        leftSection={<IconPlus size={16} />}
        disabled={curve == null || points.length >= MAX_CURVE_POINTS}
        onClick={() => onChange(addCyclePoint(cycle))}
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

/** Keeps what is typed until the field is left, so that rounding to whole seconds does not change it. */
function PlaceInCycleInput({
  seconds,
  onChange,
  isInMinutes,
  error,
}: {
  seconds: number;
  onChange: (seconds: number) => void;
  isInMinutes: boolean;
  error: string | null | undefined;
}) {
  const [typed, setTyped] = useState<number | string | null>(null);
  const factor = isInMinutes ? 60 : 1;
  return (
    <NumberInput
      label="At"
      style={{ flex: "1 1 100px" }}
      min={0}
      clampBehavior="none"
      allowNegative={false}
      allowDecimal={isInMinutes}
      decimalScale={2}
      suffix={isInMinutes ? " min" : " sec"}
      value={typed ?? Math.round((seconds / factor) * 100) / 100}
      onChange={(next) => {
        setTyped(next);
        if (typeof next === "number") {
          onChange(Math.round(next * factor));
        }
      }}
      onBlur={() => setTyped(null)}
      error={error}
    />
  );
}
