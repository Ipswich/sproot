import { Group, NumberInput, Select } from "@mantine/core";
import { useState } from "react";

type Unit = "seconds" | "minutes" | "hours";

const UNIT_SECONDS: Record<Unit, number> = {
  seconds: 1,
  minutes: 60,
  hours: 3600,
};

function largestUnit(seconds: number): Unit {
  if (seconds > 0 && seconds % 3600 === 0) return "hours";
  if (seconds > 0 && seconds % 60 === 0) return "minutes";
  return "seconds";
}

/** A number of seconds, entered in seconds, minutes or hours. */
export default function DurationSecondsInput({
  label,
  description,
  value,
  onChange,
  minSeconds = 0,
  maxSeconds,
  error,
}: {
  label: string;
  description?: string;
  value: number;
  onChange: (seconds: number) => void;
  minSeconds?: number;
  maxSeconds: number;
  error?: string | null;
}) {
  const [unit, setUnit] = useState<Unit>(() => largestUnit(value));
  const factor = UNIT_SECONDS[unit];
  return (
    <Group gap="xs" align={error ? "center" : "flex-end"} wrap="nowrap">
      <NumberInput
        style={{ flex: 1 }}
        label={label}
        description={description}
        error={error}
        min={Math.ceil(minSeconds / factor)}
        max={Math.floor(maxSeconds / factor)}
        allowDecimal={false}
        allowNegative={false}
        value={value / factor}
        onChange={(next) => {
          if (typeof next === "number" && Number.isFinite(next)) {
            onChange(Math.min(Math.max(next * factor, minSeconds), maxSeconds));
          }
        }}
      />
      <Select
        w={110}
        aria-label={`${label} unit`}
        allowDeselect={false}
        data={[
          { value: "seconds", label: "seconds" },
          { value: "minutes", label: "minutes" },
          { value: "hours", label: "hours" },
        ]}
        value={unit}
        onChange={(next) => {
          const nextUnit = (next as Unit | null) ?? "seconds";
          setUnit(nextUnit);
          onChange(
            Math.min(
              Math.max(
                Math.round(value / factor) * UNIT_SECONDS[nextUnit],
                minSeconds,
              ),
              maxSeconds,
            ),
          );
        }}
      />
    </Group>
  );
}
