import { Group, NumberInput, Select } from "@mantine/core";
import type {
  BelowMinimumRule,
  RangeFit,
} from "@sproot/common/automation/OutputRange";
import { rangeErrors, type RangeValues } from "./outputLevelForm";

const FIT_OPTIONS: { value: RangeFit; label: string }[] = [
  { value: "clamp", label: "Cut off at the range" },
  { value: "scale", label: "Scale to the range" },
];

const BELOW_MINIMUM_OPTIONS: { value: BelowMinimumRule; label: string }[] = [
  { value: "raise", label: "Minimum, but off at 0%" },
  { value: "off", label: "Turn off" },
  { value: "hold", label: "Minimum, even at 0%" },
];

/** Scaling leaves only 0% outside the range, so there are two outcomes instead of three. */
const SCALED_ZERO_OPTIONS: { value: BelowMinimumRule; label: string }[] = [
  { value: "raise", label: "Turn off" },
  { value: "hold", label: "Minimum" },
];

const FIELD_STYLE = { flex: "1 1 100px" };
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
  fitLabel?: string;
}

/** Edits the limits on a level, or the level that turns on an output that is not PWM. */
export default function RangeFields({
  range,
  onChange,
  isPwm,
  fitLabel = "Fit the curve",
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
        label="Turns on at"
        description="The output is off while the curve is below this level."
        min={1}
        value={range.minimum}
        onChange={(minimum) => update({ minimum: toLevel(minimum) })}
        error={errors.minimum}
      />
    );
  }

  const isScaled = range.fit === "scale";
  const hasMinimum = range.minimum !== "" && range.minimum > 0;
  const isLimited = hasMinimum || (range.maximum !== "" && range.maximum < 100);

  return (
    <Group gap="xs" align="flex-start">
      <NumberInput
        {...PERCENT_INPUT}
        label="Minimum"
        min={0}
        value={range.minimum}
        onChange={(minimum) => update({ minimum: toLevel(minimum) })}
        error={errors.minimum}
      />
      <NumberInput
        {...PERCENT_INPUT}
        label="Maximum"
        min={0}
        value={range.maximum}
        onChange={(maximum) => update({ maximum: toLevel(maximum) })}
        error={errors.maximum}
      />
      {isLimited ? (
        <Select
          label={fitLabel}
          style={{ flex: "1 1 200px" }}
          allowDeselect={false}
          data={FIT_OPTIONS}
          value={range.fit}
          onChange={(fit) => update({ fit: fit as RangeFit })}
        />
      ) : null}
      {hasMinimum ? (
        <Select
          label={isScaled ? "At 0%" : "Below the minimum"}
          style={{ flex: "1 1 200px" }}
          allowDeselect={false}
          data={isScaled ? SCALED_ZERO_OPTIONS : BELOW_MINIMUM_OPTIONS}
          value={
            isScaled && range.belowMinimum === "off"
              ? "raise"
              : range.belowMinimum
          }
          onChange={(rule) =>
            update({ belowMinimum: rule as BelowMinimumRule })
          }
        />
      ) : null}
    </Group>
  );
}
