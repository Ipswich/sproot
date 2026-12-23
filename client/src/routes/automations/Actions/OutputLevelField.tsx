import {
  Group,
  SegmentedControl,
  Slider,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { sensorsQuery } from "../../../requests/sensors";
import { useCoordinates } from "../../common/useSolarLunarTimes";
import CurveEditor from "./CurveEditor";
import CycleEditor from "./CycleEditor";
import CurvePreview from "./CurvePreview";
import {
  defaultSun,
  flatCurve,
  isRangeValid,
  isVaried,
  isVariationValid,
  toRange,
  toVariation,
  type OutputLevelValues,
} from "./outputLevelForm";
import RangeFields from "./RangeFields";
import SensorEditor from "./SensorEditor";
import { defaultSensor } from "./sensorLevelForm";
import SunEditor from "./SunEditor";
import VariationFields from "./VariationFields";

interface OutputLevelFieldProps {
  output: Pick<IOutputBase, "isPwm" | "automationTimeout">;
  value: OutputLevelValues;
  onChange: (value: OutputLevelValues) => void;
}

/** Picks what an action sets its output to: a fixed level, or a curve that follows the day, a cycle, the sun or a sensor. */
export default function OutputLevelField({
  output,
  value: level,
  onChange,
}: OutputLevelFieldProps) {
  const coordinates = useCoordinates();
  const { data: sensors } = useQuery(sensorsQuery);
  return (
    <Stack gap="md">
      <SegmentedControl
        fullWidth
        size="xs"
        aria-label="Level type"
        styles={{ label: { paddingInline: 4 } }}
        data={[
          { value: "fixed", label: "Fixed" },
          { value: "curve", label: "Daily" },
          { value: "cycle", label: "Repeating" },
          { value: "sun", label: "Sun" },
          { value: "sensor", label: "Sensor" },
        ]}
        value={level.kind}
        onChange={(kind) =>
          onChange({
            ...level,
            kind: kind as OutputLevelValues["kind"],
            sun:
              level.sun ??
              (kind === "sun" ? defaultSun(coordinates?.latitude) : null),
            sensor:
              level.sensor ??
              (kind === "sensor"
                ? defaultSensor(Object.values(sensors ?? {})[0])
                : null),
          })
        }
      />
      {level.kind === "curve" ? (
        <CurveEditor
          points={level.points}
          onChange={(points) => onChange({ ...level, points })}
          range={level.range}
          onRangeChange={(range) => onChange({ ...level, range })}
          variation={level.variation}
          onVariationChange={(variation) => onChange({ ...level, variation })}
          isPwm={output.isPwm}
          timeoutSeconds={output.automationTimeout}
        />
      ) : level.kind === "cycle" ? (
        <CycleEditor
          cycle={level.cycle}
          onChange={(cycle) => onChange({ ...level, cycle })}
          range={level.range}
          onRangeChange={(range) => onChange({ ...level, range })}
          variation={level.variation}
          onVariationChange={(variation) => onChange({ ...level, variation })}
          isPwm={output.isPwm}
          timeoutSeconds={output.automationTimeout}
        />
      ) : level.kind === "sun" && level.sun ? (
        <SunEditor
          sun={level.sun}
          onChange={(sun) => onChange({ ...level, sun })}
          range={level.range}
          onRangeChange={(range) => onChange({ ...level, range })}
          variation={level.variation}
          onVariationChange={(variation) => onChange({ ...level, variation })}
          isPwm={output.isPwm}
          timeoutSeconds={output.automationTimeout}
        />
      ) : level.kind === "sensor" && level.sensor ? (
        <SensorEditor
          value={level.sensor}
          onChange={(sensor) => onChange({ ...level, sensor })}
          range={level.range}
          onRangeChange={(range) => onChange({ ...level, range })}
          variation={level.variation}
          onVariationChange={(variation) => onChange({ ...level, variation })}
          isPwm={output.isPwm}
        />
      ) : output.isPwm ? (
        <Stack gap="xs">
          <Text fw={500} size="sm">
            Target level
          </Text>
          <Slider
            min={0}
            max={100}
            step={1}
            thumbLabel="Target level"
            label={(value) => `${value}%`}
            marks={[
              { value: 20, label: "20%" },
              { value: 50, label: "50%" },
              { value: 80, label: "80%" },
            ]}
            value={level.value}
            onChange={(value) => onChange({ ...level, value })}
            mb="xl"
          />
          <VariationFields
            variation={level.variation}
            onChange={(variation) => onChange({ ...level, variation })}
          />
          {isVaried(level, output.isPwm) ? (
            <VariedLevel
              level={level}
              onChange={onChange}
              timeoutSeconds={output.automationTimeout}
            />
          ) : null}
        </Stack>
      ) : (
        <Group justify="space-between" wrap="nowrap">
          <Text fw={500} size="sm">
            Power state
          </Text>
          <Switch
            size="xl"
            aria-label="Power state"
            onLabel="On"
            offLabel="Off"
            withThumbIndicator={false}
            checked={level.value > 0}
            onChange={(event) =>
              onChange({
                ...level,
                value: event.currentTarget.checked ? 100 : 0,
              })
            }
          />
        </Group>
      )}
    </Stack>
  );
}

/** The limits and preview of a fixed level that changes at random. */
function VariedLevel({
  level,
  onChange,
  timeoutSeconds,
}: {
  level: OutputLevelValues;
  onChange: (value: OutputLevelValues) => void;
  timeoutSeconds: number;
}) {
  const curve = useMemo(() => flatCurve(level.value), [level.value]);
  const range = useMemo(() => toRange(level.range, true), [level.range]);
  const variation = useMemo(
    () => toVariation(level.variation),
    [level.variation],
  );
  return (
    <>
      <RangeFields
        range={level.range}
        onChange={(range) => onChange({ ...level, range })}
        isPwm
        fitLabel="Fit the level"
      />
      {isRangeValid(level.range) && isVariationValid(level.variation) ? (
        <CurvePreview
          curve={curve}
          curveLabel="Level"
          variation={variation}
          range={range}
          isPwm
          timeoutSeconds={timeoutSeconds}
          eventTimes={null}
        />
      ) : null}
    </>
  );
}
