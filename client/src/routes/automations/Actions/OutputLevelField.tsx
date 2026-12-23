import {
  Group,
  SegmentedControl,
  Slider,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import CurveEditor from "./CurveEditor";
import type { OutputLevelValues } from "./outputLevelForm";

interface OutputLevelFieldProps {
  output: Pick<IOutputBase, "isPwm" | "automationTimeout">;
  value: OutputLevelValues;
  onChange: (value: OutputLevelValues) => void;
}

/** Picks what an action sets its output to: a fixed level, or a curve over the day. */
export default function OutputLevelField({
  output,
  value: level,
  onChange,
}: OutputLevelFieldProps) {
  return (
    <Stack gap="md">
      <SegmentedControl
        fullWidth
        aria-label="Level type"
        data={[
          { value: "fixed", label: "Fixed" },
          { value: "curve", label: "Daily curve" },
        ]}
        value={level.kind}
        onChange={(kind) =>
          onChange({ ...level, kind: kind as OutputLevelValues["kind"] })
        }
      />
      {level.kind === "curve" ? (
        <CurveEditor
          points={level.points}
          onChange={(points) => onChange({ ...level, points })}
          range={level.range}
          onRangeChange={(range) => onChange({ ...level, range })}
          isPwm={output.isPwm}
          timeoutSeconds={output.automationTimeout}
        />
      ) : output.isPwm ? (
        <Stack gap="xs" pb="md">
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
          />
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
