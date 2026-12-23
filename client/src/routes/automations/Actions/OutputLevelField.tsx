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
import { useMemo, useState } from "react";
import { sensorsQuery } from "../../../requests/sensors";
import { useCoordinates } from "../../common/useSolarLunarTimes";
import ChartPlaceholder from "./ChartPlaceholder";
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

/** Picks what an action sets its output to: a fixed level, or a curve that follows the day, a cycle, the sun or a sensor. An output that is not PWM follows a sensor through a condition, so that choice is only there when its action already uses it. */
export default function OutputLevelField({
  output,
  value: level,
  onChange,
}: OutputLevelFieldProps) {
  const coordinates = useCoordinates();
  const { data: sensors } = useQuery(sensorsQuery);
  const [startedOnSensor] = useState(level.kind === "sensor");
  return (
    <Stack gap="md">
      <Stack gap={4}>
        <Text fw={500} size="sm">
          Output level
        </Text>
        <SegmentedControl
          fullWidth
          size="xs"
          aria-label="Output level"
          styles={{ label: { paddingInline: 4 } }}
          data={[
            { value: "fixed", label: "Fixed" },
            { value: "curve", label: "Daily" },
            { value: "cycle", label: "Cycle" },
            { value: "sun", label: "Solar" },
            ...(output.isPwm || startedOnSensor
              ? [{ value: "sensor", label: "Sensor" }]
              : []),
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
      </Stack>
      <Text size="sm" c="dimmed">
        {`While the conditions are met, ${describeKindOfLevel(level.kind, output.isPwm)}.`}
      </Text>
      {level.kind === "fixed" ? (
        output.isPwm ? (
          <FixedLevel
            level={level}
            onChange={onChange}
            timeoutSeconds={output.automationTimeout}
          />
        ) : (
          <FixedPowerState
            level={level}
            onChange={onChange}
            timeoutSeconds={output.automationTimeout}
          />
        )
      ) : null}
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
      ) : null}
      {level.kind === "cycle" ? (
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
      ) : null}
      {level.kind === "sun" && level.sun ? (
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
      ) : null}
      {level.kind === "sensor" && level.sensor ? (
        <SensorEditor
          value={level.sensor}
          onChange={(sensor) => onChange({ ...level, sensor })}
          range={level.range}
          onRangeChange={(range) => onChange({ ...level, range })}
          variation={level.variation}
          onVariationChange={(variation) => onChange({ ...level, variation })}
          isPwm={output.isPwm}
        />
      ) : null}
    </Stack>
  );
}

function describeKindOfLevel(
  kind: OutputLevelValues["kind"],
  isPwm: boolean,
): string {
  switch (kind) {
    case "fixed":
      return isPwm
        ? "the output stays at one level"
        : "the output is on or off";
    case "curve":
      return "the level depends on the time of day";
    case "cycle":
      return "the level repeats the same cycle";
    case "sun":
      return "the level follows the strength of the sun";
    case "sensor":
      return "the level depends on a sensor's reading";
  }
}

/** One level for a dimmable output. The limits are for its random changes. */
function FixedLevel({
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
  const hasVariation = isVaried(level, true);
  return (
    <Stack gap="sm">
      {isVariationValid(level.variation) &&
      (!hasVariation || isRangeValid(level.range)) ? (
        <CurvePreview
          curve={curve}
          curveLabel="Level"
          variation={variation}
          range={hasVariation ? range : null}
          isPwm
          timeoutSeconds={timeoutSeconds}
          eventTimes={null}
        />
      ) : (
        <ChartPlaceholder />
      )}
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
      <RangeFields
        range={level.range}
        onChange={(range) => onChange({ ...level, range })}
        isPwm
        isDisabled={!hasVariation}
      />
    </Stack>
  );
}

/** On or off, for an output that is not dimmable. */
function FixedPowerState({
  level,
  onChange,
  timeoutSeconds,
}: {
  level: OutputLevelValues;
  onChange: (value: OutputLevelValues) => void;
  timeoutSeconds: number;
}) {
  const curve = useMemo(() => flatCurve(level.value), [level.value]);
  return (
    <Stack gap="sm">
      <CurvePreview
        curve={curve}
        curveLabel="Level"
        variation={null}
        range={null}
        isPwm={false}
        hidesCurve
        timeoutSeconds={timeoutSeconds}
        eventTimes={null}
      />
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
    </Stack>
  );
}
