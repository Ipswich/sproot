import { Button, Group, Select, Stack, Text } from "@mantine/core";
import { MAX_CURVE_POINTS } from "@sproot/common/automation/OutputCurve";
import type { ReadingType } from "@sproot/common/sensors/ReadingType";
import { IconPlus } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import SignedNumberInput from "../../../components/SignedNumberInput";
import { sensorsQuery } from "../../../requests/sensors";
import ChartPlaceholder from "./ChartPlaceholder";
import CurvePointRow from "./CurvePointRow";
import {
  canRemovePoint,
  isRangeValid,
  toRange,
  isVariationValid,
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
  toSensorCurve,
  withReadingType,
  withSensor,
  type SensorPointValues,
  type SensorValues,
} from "./sensorLevelForm";
import SensorPreview from "./SensorPreview";
import SwitchingHint from "./SwitchingHint";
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

/** Edits a curve that follows a sensor: which one, and the level at each reading. */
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
  const { sensorId, readingType, points } = value;
  const sensor = sensors.find(({ id }) => Number(id) === sensorId);
  const curve = useMemo(() => toSensorCurve(value), [value]);
  const outputRange = useMemo(() => toRange(range, isPwm), [range, isPwm]);
  const outputVariation = useMemo(
    () => (isVariationValid(variation) ? toVariation(variation) : null),
    [variation],
  );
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
      {curve && isRangeValid(range) ? (
        <SensorPreview
          curve={curve}
          sensor={sensor}
          range={outputRange}
          variation={outputVariation}
          isPwm={isPwm}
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
        isVaried={toVariation(variation) != null}
        isPwm={isPwm}
      />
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
          <SignedNumberInput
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

      <VariationFields variation={variation} onChange={onVariationChange} />
      {isPwm ? (
        <RangeFields range={range} onChange={onRangeChange} isPwm />
      ) : null}
    </Stack>
  );
}
