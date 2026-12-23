import { Group, NumberInput, Select, Stack, Switch } from "@mantine/core";
import { MAX_VARIATION_MINUTES } from "@sproot/common/automation/OutputVariation";
import {
  variationErrors,
  type EventDirection,
  type VariationValues,
} from "./outputLevelForm";

const DIRECTION_OPTIONS: { value: EventDirection; label: string }[] = [
  { value: "down", label: "Lower, like clouds" },
  { value: "up", label: "Higher, like gusts" },
];

const WHOLE_NUMBER = {
  min: 1,
  clampBehavior: "strict",
  allowDecimal: false,
  allowNegative: false,
  style: { flex: "1 1 90px" },
} as const;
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

/** Edits the random changes to a level: a slow drift, passing events, or both. */
export default function VariationFields({
  variation,
  onChange,
}: VariationFieldsProps) {
  const { drift, events } = variation;
  const errors = variationErrors(variation);
  const updateDrift = (changes: Partial<VariationValues["drift"]>) =>
    onChange({ ...variation, drift: { ...drift, ...changes } });
  const updateEvents = (changes: Partial<VariationValues["events"]>) =>
    onChange({ ...variation, events: { ...events, ...changes } });
  const toNumber = (value: number | string) =>
    typeof value === "number" ? value : "";

  return (
    <Stack gap="xs">
      <Switch
        label="Random drift"
        aria-label="Random drift"
        description="Wanders slowly above and below the level."
        checked={drift.isOn}
        onChange={(event) => updateDrift({ isOn: event.currentTarget.checked })}
      />
      {drift.isOn ? (
        <Group gap="xs" align="flex-start">
          <NumberInput
            {...PERCENT_INPUT}
            label="Drift by up to"
            prefix="± "
            value={drift.amount}
            onChange={(amount) => updateDrift({ amount: toNumber(amount) })}
            error={errors.driftAmount}
          />
          <NumberInput
            {...MINUTES_INPUT}
            label="Changes every"
            value={drift.everyMinutes}
            onChange={(minutes) =>
              updateDrift({ everyMinutes: toNumber(minutes) })
            }
            error={errors.driftEveryMinutes}
          />
        </Group>
      ) : null}

      <Switch
        label="Random events"
        aria-label="Random events"
        description="Changes the level for a while at random moments."
        checked={events.isOn}
        onChange={(event) =>
          updateEvents({ isOn: event.currentTarget.checked })
        }
      />
      {events.isOn ? (
        <>
          <Group gap="xs" align="flex-start">
            <Select
              label="Events go"
              style={{ flex: "2 1 180px" }}
              allowDeselect={false}
              data={DIRECTION_OPTIONS}
              value={events.direction}
              onChange={(direction) =>
                updateEvents({ direction: direction as EventDirection })
              }
            />
            <NumberInput
              {...PERCENT_INPUT}
              label="By up to"
              value={events.amount}
              onChange={(amount) => updateEvents({ amount: toNumber(amount) })}
              error={errors.eventAmount}
            />
            <NumberInput
              {...MINUTES_INPUT}
              label="One every"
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
              label="Shortest"
              value={events.minMinutes}
              onChange={(minutes) =>
                updateEvents({ minMinutes: toNumber(minutes) })
              }
              error={errors.eventMinMinutes}
            />
            <NumberInput
              {...MINUTES_INPUT}
              label="Longest"
              value={events.maxMinutes}
              onChange={(minutes) =>
                updateEvents({ maxMinutes: toNumber(minutes) })
              }
              error={errors.eventMaxMinutes}
            />
          </Group>
        </>
      ) : null}
    </Stack>
  );
}
