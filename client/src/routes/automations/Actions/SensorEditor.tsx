import {
  Button,
  Group,
  NumberInput,
  Select,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import {
  MAX_CURVE_POINTS,
  MISSING_READING_SECONDS,
} from "@sproot/common/automation/OutputCurve";
import type { ReadingType } from "@sproot/common/sensors/ReadingType";
import { IconPlus } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { sensorsQuery } from "../../../requests/sensors";
import CurvePointRow from "./CurvePointRow";
import {
  canRemovePoint,
  isRangeValid,
  toRange,
  toVariation,
  type RangeValues,
  type VariationValues,
} from "./outputLevelForm";
import RangeFields from "./RangeFields";
import {
  addSensorPoint,
  readingTypesOf,
  readingUnit,
  sensorPointErrors,
  straightPoints,
  toSensorCurve,
  withReadingType,
  withSensor,
  type SensorPointValues,
  type SensorValues,
} from "./sensorLevelForm";
import SensorPreview from "./SensorPreview";
import VariationFields from "./VariationFields";

const REFRESH_MILLISECONDS = 10_000;
const HALF_ROW = { flex: "1 1 200px" };

interface SensorEditorProps {
  value: SensorValues;
  onChange: (value: SensorValues) => void;
  range: RangeValues;
  onRangeChange: (range: RangeValues) => void;
  variation: VariationValues;
  onVariationChange: (variation: VariationValues) => void;
  isPwm: boolean;
}

/** Edits a curve that follows a sensor: which one, the level at each reading, and the level without one. */
export default function SensorEditor({
  value,
  onChange,
  range,
  onRangeChange,
  variation,
  onVariationChange,
  isPwm,
}: SensorEditorProps) {
  const sensorsResult = useQuery({
    ...sensorsQuery,
    refetchInterval: REFRESH_MILLISECONDS,
  });
  const sensors = Object.values(sensorsResult.data ?? {});
  const { sensorId, readingType, points, fallbackLevel } = value;
  const sensor = sensors.find(({ id }) => Number(id) === sensorId);
  const curve = useMemo(() => toSensorCurve(value), [value]);
  const outputRange = useMemo(() => toRange(range, isPwm), [range, isPwm]);
  const errors = sensorPointErrors(points);
  const setPoints = (next: SensorPointValues[]) =>
    onChange({ ...value, points: next });
  const updatePoint = (key: number, changes: Partial<SensorPointValues>) =>
    setPoints(
      points.map((point) =>
        point.key === key ? { ...point, ...changes } : point,
      ),
    );

  if (sensorsResult.isSuccess && sensors.length === 0) {
    return (
      <Text size="sm" c="orange">
        There are no sensors to follow. Add one in the sensor settings first.
      </Text>
    );
  }

  return (
    <Stack gap="sm">
      <Group gap="xs" align="flex-start">
        <Select
          label="Sensor"
          style={HALF_ROW}
          allowDeselect={false}
          data={sensors.map(({ id, name }) => ({
            value: String(id),
            label: name,
          }))}
          value={sensor == null ? null : String(sensorId)}
          onChange={(id) =>
            onChange(
              withSensor(
                value,
                sensors.find((other) => String(other.id) === id)!,
              ),
            )
          }
          error={
            sensorsResult.isSuccess && sensor == null
              ? sensorId == null
                ? "Pick a sensor"
                : "This sensor was deleted. Pick another one."
              : null
          }
        />
        <Select
          label="Reading"
          style={HALF_ROW}
          allowDeselect={false}
          data={(sensor ? readingTypesOf(sensor) : [readingType]).map(
            (type) => ({
              value: type,
              label: type.charAt(0).toUpperCase() + type.slice(1),
            }),
          )}
          value={readingType}
          onChange={(type) =>
            onChange(withReadingType(value, type as ReadingType))
          }
        />
      </Group>
      <Group gap="xs">
        <Text size="sm" c="dimmed">
          Start from
        </Text>
        <Button
          size="compact-sm"
          variant="light"
          onClick={() => setPoints(straightPoints(points, readingType, "up"))}
        >
          More when higher
        </Button>
        <Button
          size="compact-sm"
          variant="light"
          onClick={() => setPoints(straightPoints(points, readingType, "down"))}
        >
          More when lower
        </Button>
      </Group>

      {curve && isRangeValid(range) ? (
        <SensorPreview
          curve={curve}
          sensor={sensor}
          range={outputRange}
          isVaried={toVariation(variation) != null}
          isPwm={isPwm}
        />
      ) : (
        <Text size="sm" c="dimmed">
          Complete the fields to see the curve.
        </Text>
      )}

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
          <NumberInput
            label="At"
            style={{ flex: "1 1 100px" }}
            decimalScale={3}
            suffix={readingUnit(readingType)}
            value={point.reading}
            onChange={(reading) => updatePoint(point.key, { reading })}
            error={errors[index]?.reading}
          />
        </CurvePointRow>
      ))}

      <Button
        variant="light"
        leftSection={<IconPlus size={16} />}
        disabled={curve == null || points.length >= MAX_CURVE_POINTS}
        onClick={() => onChange(addSensorPoint(value))}
      >
        Add point
      </Button>

      <FallbackField
        level={fallbackLevel}
        onChange={(level) => onChange({ ...value, fallbackLevel: level })}
        isPwm={isPwm}
      />
      <VariationFields variation={variation} onChange={onVariationChange} />
      <RangeFields range={range} onChange={onRangeChange} isPwm={isPwm} />
    </Stack>
  );
}

function FallbackField({
  level,
  onChange,
  isPwm,
}: {
  level: number | "";
  onChange: (level: number | "") => void;
  isPwm: boolean;
}) {
  const description = `Used when the sensor gives no reading for ${MISSING_READING_SECONDS / 60} minutes.`;
  return isPwm ? (
    <NumberInput
      label="Level without a reading"
      description={`${description} The range and random changes don't apply to it.`}
      min={0}
      max={100}
      clampBehavior="strict"
      allowDecimal={false}
      allowNegative={false}
      suffix="%"
      value={level}
      onChange={(next) => onChange(typeof next === "number" ? next : "")}
      error={level === "" ? "Enter a level" : null}
    />
  ) : (
    <Switch
      label="On without a reading"
      aria-label="On without a reading"
      description={description}
      checked={level !== "" && level > 0}
      onChange={(event) => onChange(event.currentTarget.checked ? 100 : 0)}
    />
  );
}
