import { SegmentedControl, Select, Stack, Text } from "@mantine/core";
import { TimeInput } from "@mantine/dates";
import {
  DYNAMIC_TIME_POINT_LABELS,
  DYNAMIC_TIME_POINT_VALUES,
  type DynamicTimePoint,
} from "@sproot/common/automation/TimeConditionTimePoints";
import type { ReactNode } from "react";
import SignedNumberInput from "../../components/SignedNumberInput";
import { formatTimeOfDay, type TimeExpression } from "./timeExpression";
import type { SolarLunarTimesMap } from "./useSolarLunarTimes";

interface TimeExpressionFieldProps {
  label: string;
  value: TimeExpression;
  onChange: (value: TimeExpression) => void;
  error?: ReactNode;
  required?: boolean;
  /** Whether an event can have an offset. */
  withOffset?: boolean;
  /** When each event is today, or null when that is not known and events cannot be picked. */
  solarLunarTimes: SolarLunarTimesMap | null;
}

/** Picks a clock time, or a solar or lunar event. */
export default function TimeExpressionField({
  label,
  value,
  onChange,
  error,
  required = false,
  withOffset = true,
  solarLunarTimes,
}: TimeExpressionFieldProps) {
  return (
    <Stack gap="xs">
      <SegmentedControl
        fullWidth
        value={value.mode}
        onChange={(mode) => onChange({ mode, value: "", offsetMinutes: "" })}
        data={[
          { label: "Clock", value: "clock" },
          {
            label: "Solar/Lunar",
            value: "dynamic",
            disabled: !solarLunarTimes,
          },
        ]}
      />
      {value.mode === "clock" ? (
        <TimeInput
          withAsterisk={required}
          label={label}
          value={value.value}
          onChange={(event) =>
            onChange({ ...value, value: event.currentTarget.value })
          }
          error={error}
        />
      ) : (
        <>
          <Select
            withAsterisk={required}
            searchable
            allowDeselect={false}
            label={label}
            placeholder="Select a solar or lunar event"
            data={DYNAMIC_TIME_POINT_VALUES.map((point) => ({
              value: point,
              label: DYNAMIC_TIME_POINT_LABELS[point],
            }))}
            value={value.value || null}
            onChange={(point) => onChange({ ...value, value: point ?? "" })}
            error={error}
            renderOption={({ option }) => {
              const time = solarLunarTimes?.[option.value as DynamicTimePoint];
              return (
                <span>
                  {option.label}
                  {time ? (
                    <Text span c="dimmed" size="sm">
                      {" "}
                      ({formatTimeOfDay(time)})
                    </Text>
                  ) : null}
                </span>
              );
            }}
          />
          {withOffset ? (
            <SignedNumberInput
              allowDecimal={false}
              description="Negative is before the event. Positive is after."
              label={`${label} offset`}
              step={1}
              suffix=" min"
              value={value.offsetMinutes}
              onChange={(offset) =>
                onChange({
                  ...value,
                  offsetMinutes: typeof offset === "number" ? offset : "",
                })
              }
            />
          ) : null}
        </>
      )}
    </Stack>
  );
}
