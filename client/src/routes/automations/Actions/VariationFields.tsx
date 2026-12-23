import {
  Divider,
  Group,
  NumberInput,
  type NumberInputProps,
  SegmentedControl,
  Stack,
  Switch,
} from "@mantine/core";
import { MAX_VARIATION_MINUTES } from "@sproot/common/automation/OutputVariation";
import Reveal from "../../../components/Reveal";
import {
  variationErrors,
  type EventDirection,
  type VariationValues,
} from "./outputLevelForm";

const DIRECTION_OPTIONS: { value: EventDirection; label: string }[] = [
  { value: "down", label: "Dips" },
  { value: "up", label: "Boosts" },
];

const WHOLE_NUMBER = {
  min: 1,
  clampBehavior: "strict",
  allowDecimal: false,
  allowNegative: false,
  style: { flex: "1 1 120px" },
  inputWrapperOrder: ["label", "input", "description", "error"],
} satisfies NumberInputProps;
const PERCENT_INPUT = { ...WHOLE_NUMBER, max: 100, suffix: "%" } as const;
const MINUTES_INPUT = {
  ...WHOLE_NUMBER,
  max: MAX_VARIATION_MINUTES,
  suffix: " min",
} as const;

interface VariationFieldsProps {
  variation: VariationValues;
  onChange: (variation: VariationValues) => void;
}

/** Edits the random changes to a level, below a line that sets them apart from the level itself. */
export default function VariationFields({
  variation,
  onChange,
}: VariationFieldsProps) {
  const { drift, events } = variation;
  const errors = variationErrors(variation);
  const isBoost = events.direction === "up";
  const change = isBoost ? "Boost" : "Dip";
  const updateDrift = (changes: Partial<VariationValues["drift"]>) =>
    onChange({ ...variation, drift: { ...drift, ...changes } });
  const updateEvents = (changes: Partial<VariationValues["events"]>) =>
    onChange({ ...variation, events: { ...events, ...changes } });
  const toNumber = (value: number | string) =>
    typeof value === "number" ? value : "";

  return (
    <Stack gap="sm">
      <Divider my={4} />
      <div>
        <Switch
          withThumbIndicator={false}
          label="Random drift"
          aria-label="Random drift"
          description="Gradual changes around the set value"
          checked={drift.isOn}
          onChange={(event) =>
            updateDrift({ isOn: event.currentTarget.checked })
          }
        />
        <Reveal expanded={drift.isOn} pt="xs">
          <Stack gap="xs">
            <Group gap="xs" align="flex-start">
              <NumberInput
                {...PERCENT_INPUT}
                label="Drift by"
                description="Jitter from set value"
                prefix="± "
                value={drift.amount}
                onChange={(amount) => updateDrift({ amount: toNumber(amount) })}
                error={errors.driftAmount}
              />
              <NumberInput
                {...MINUTES_INPUT}
                label="Drift update interval"
                value={drift.everyMinutes}
                onChange={(minutes) =>
                  updateDrift({ everyMinutes: toNumber(minutes) })
                }
                error={errors.driftEveryMinutes}
              />
            </Group>
          </Stack>
        </Reveal>
      </div>

      <div>
        <Switch
          withThumbIndicator={false}
          label="Random dips or boosts"
          aria-label="Random dips or boosts"
          description="Random in timing, size and duration"
          checked={events.isOn}
          onChange={(event) =>
            updateEvents({ isOn: event.currentTarget.checked })
          }
        />
        <Reveal expanded={events.isOn} pt="xs">
          <Stack gap="xs">
            <SegmentedControl
              fullWidth
              size="xs"
              aria-label="Dips or boosts"
              data={DIRECTION_OPTIONS}
              value={events.direction}
              onChange={(direction) =>
                updateEvents({ direction: direction as EventDirection })
              }
            />
            <Group gap="xs" align="flex-start">
              <NumberInput
                {...PERCENT_INPUT}
                label={`${change} limit`}
                description={
                  isBoost
                    ? "Increase relative to set value"
                    : "Decrease relative to set value"
                }
                value={events.amount}
                onChange={(amount) =>
                  updateEvents({ amount: toNumber(amount) })
                }
                error={errors.eventAmount}
              />
              <NumberInput
                {...MINUTES_INPUT}
                label={`${change} window`}
                description={`One ${change.toLowerCase()} per window, at a random time`}
                value={events.everyMinutes}
                onChange={(minutes) =>
                  updateEvents({ everyMinutes: toNumber(minutes) })
                }
                error={errors.eventEveryMinutes}
              />
            </Group>
            <Group gap="xs" align="flex-start">
              <NumberInput
                {...MINUTES_INPUT}
                label="Minimum duration"
                value={events.minMinutes}
                onChange={(minutes) =>
                  updateEvents({ minMinutes: toNumber(minutes) })
                }
                error={errors.eventMinMinutes}
              />
              <NumberInput
                {...MINUTES_INPUT}
                label="Maximum duration"
                value={events.maxMinutes}
                onChange={(minutes) =>
                  updateEvents({ maxMinutes: toNumber(minutes) })
                }
                error={errors.eventMaxMinutes}
              />
            </Group>
          </Stack>
        </Reveal>
      </div>
    </Stack>
  );
}
