import { Text } from "@mantine/core";
import type {
  CycleCurve,
  SensorCurve,
  TimeOfDayCurve,
} from "@sproot/common/automation/OutputCurve";
import type { OutputRange } from "@sproot/common/automation/OutputRange";
import Reveal from "../../../components/Reveal";
import { onlySwitches } from "./outputLevelForm";

const CONDITIONS = {
  timeOfDay: "a Time condition set to Between",
  cycle: "a Time condition set to Periodic",
  sensor: "a Sensor condition",
};

interface SwitchingHintProps {
  curve: TimeOfDayCurve | CycleCurve | SensorCurve | null;
  range: OutputRange | null;
  isVaried: boolean;
  isPwm: boolean;
}

/** Points to a condition when a curve only decides when the output is on. */
export default function SwitchingHint({
  curve,
  range,
  isVaried,
  isPwm,
}: SwitchingHintProps) {
  return (
    <Reveal
      expanded={curve != null && !isVaried && onlySwitches(curve, range, isPwm)}
    >
      <Text size="xs" c="dimmed">
        {curve == null
          ? null
          : `This only switches the output on and off. To keep that with the automation's other conditions, you can use a Fixed action with ${CONDITIONS[curve.input]} instead.`}
      </Text>
    </Reveal>
  );
}
