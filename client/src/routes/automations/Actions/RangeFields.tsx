import { Group, NumberInput, Select, Stack, Switch } from "@mantine/core";
import type { BelowMinimumRule } from "@sproot/common/automation/OutputRange";
import Reveal from "../../../components/Reveal";
import { rangeErrors, type RangeValues } from "./outputLevelForm";

const BELOW_MINIMUM_OPTIONS: { value: BelowMinimumRule; label: string }[] = [
  { value: "hold", label: "Hold minimum" },
  { value: "raise", label: "Hold minimum, off at 0%" },
  { value: "off", label: "Off" },
];

const FIELD_STYLE = { flex: "1 1 100px" };
/** Reserved whether or not the select is shown, so that nothing moves when it comes and goes. */
const SELECT_HEIGHT = 62;
const RULE_STYLE = { flex: "1 1 200px" };
const PERCENT_INPUT = {
  max: 100,
  clampBehavior: "strict",
  allowDecimal: false,
  allowNegative: false,
  suffix: "%",
  style: FIELD_STYLE,
} as const;

interface RangeFieldsProps {
  range: RangeValues;
  onChange: (range: RangeValues) => void;
  isPwm: boolean;
  /** Whether there is nothing to limit, which turns the limits off without losing them. */
  isDisabled?: boolean;
}

/** Edits the limits on a level, or the level that turns on an output that is not PWM. */
export default function RangeFields({
  range,
  onChange,
  isPwm,
  isDisabled = false,
}: RangeFieldsProps) {
  const errors = rangeErrors(range);
  const update = (changes: Partial<RangeValues>) =>
    onChange({ ...range, ...changes });
  const toLevel = (level: number | string) =>
    typeof level === "number" ? level : "";

  if (!isPwm) {
    return (
      <NumberInput
        {...PERCENT_INPUT}
        style={{ flex: "none" }}
        label="Turn on when the curve reaches"
        description="Below this level, the output is off."
        min={1}
        value={range.minimum}
        onChange={(minimum) => update({ minimum: toLevel(minimum) })}
        error={errors.minimum}
      />
    );
  }

  const isScaled = range.fit === "scale";
  const hasMinimum = range.minimum !== "" && range.minimum > 0;
  const isOn = range.isOn && !isDisabled;

  return (
    <div>
      <Switch
        withThumbIndicator={false}
        label="Output limits"
        aria-label="Output limits"
        description="Minimum and maximum output values"
        disabled={isDisabled}
        checked={isOn}
        onChange={(event) => update({ isOn: event.currentTarget.checked })}
      />
      <Reveal expanded={isOn} pt="xs">
        <Group gap="xs" align="flex-start">
          <NumberInput
            {...PERCENT_INPUT}
            label="Minimum value"
            min={0}
            value={range.minimum}
            onChange={(minimum) => update({ minimum: toLevel(minimum) })}
            error={errors.minimum}
          />
          <NumberInput
            {...PERCENT_INPUT}
            label="Maximum value"
            min={0}
            value={range.maximum}
            onChange={(maximum) => update({ maximum: toLevel(maximum) })}
            error={errors.maximum}
          />
        </Group>
        <Group mt="xs" gap="xs" align="center" mih={SELECT_HEIGHT}>
          <Switch
            style={RULE_STYLE}
            withThumbIndicator={false}
            label="Scale output to min/max values"
            aria-label="Scale output to min/max values"
            checked={isScaled}
            onChange={(event) =>
              update({ fit: event.currentTarget.checked ? "scale" : "clamp" })
            }
          />
          <Stack
            gap={0}
            justify="center"
            style={RULE_STYLE}
            mih={hasMinimum ? SELECT_HEIGHT : 0}
          >
            <Reveal expanded={hasMinimum}>
              {isScaled ? (
                <Switch
                  withThumbIndicator={false}
                  label="Off at minimum"
                  aria-label="Off at minimum"
                  checked={range.belowMinimum !== "hold"}
                  onChange={(event) =>
                    update({
                      belowMinimum: event.currentTarget.checked
                        ? "raise"
                        : "hold",
                    })
                  }
                />
              ) : (
                <Select
                  label="Below minimum value"
                  allowDeselect={false}
                  data={BELOW_MINIMUM_OPTIONS}
                  value={range.belowMinimum}
                  onChange={(rule) =>
                    update({ belowMinimum: rule as BelowMinimumRule })
                  }
                />
              )}
            </Reveal>
          </Stack>
        </Group>
      </Reveal>
    </div>
  );
}
