import { Input, NumberInput, SegmentedControl } from "@mantine/core";
import { useState } from "react";

interface FailsafeFieldProps {
  isPwm: boolean;
  /** A level from 0 to 100, or null to hold the current one. */
  value: number | null;
  onChange: (value: number | null) => void;
}

const VALUE_OF_MODE = { off: 0, value: 100, hold: null };

export default function FailsafeField({
  isPwm,
  value,
  onChange,
}: FailsafeFieldProps) {
  const mode = value === null ? "hold" : value ? "value" : "off";
  const [input, setInput] = useState<string | number>(value || 100);

  return (
    <>
      <Input.Wrapper
        label="Failsafe"
        description="What the output does when the device hears nothing from Sproot for 60 seconds"
      >
        <SegmentedControl
          fullWidth
          mt={4}
          data={[
            { label: "Off", value: "off" },
            { label: isPwm ? "Set value" : "On", value: "value" },
            { label: "Hold", value: "hold" },
          ]}
          value={mode}
          onChange={(newMode) => {
            onChange(VALUE_OF_MODE[newMode]);
            setInput(100);
          }}
        />
      </Input.Wrapper>
      {isPwm && mode === "value" ? (
        <NumberInput
          label="Failsafe value"
          maw={160}
          min={1}
          max={100}
          suffix="%"
          allowDecimal={false}
          allowNegative={false}
          clampBehavior="blur"
          value={input}
          onChange={(newInput) => {
            setInput(newInput);
            if (
              typeof newInput === "number" &&
              newInput >= 1 &&
              newInput <= 100
            ) {
              onChange(newInput);
            }
          }}
          onBlur={() => setInput(value ?? 100)}
        />
      ) : null}
    </>
  );
}
