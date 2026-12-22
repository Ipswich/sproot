import { Group, Slider, Switch } from "@mantine/core";
import { useState } from "react";

interface ManualControlProps {
  isPwm: boolean;
  value: number;
  disabled: boolean;
  /** Settles once `value` is up to date again. */
  onChange: (value: number) => Promise<unknown>;
}

/** A slider for a dimmable output, or a switch for one that is only on or off. */
export default function ManualControl({
  isPwm,
  value,
  disabled,
  onChange,
}: ManualControlProps) {
  const [draggedValue, setDraggedValue] = useState<number | null>(null);

  if (!isPwm) {
    return (
      <Group justify="space-around">
        <Switch
          size="xl"
          aria-label="Power"
          disabled={disabled}
          onLabel="On"
          offLabel="Off"
          withThumbIndicator={false}
          checked={value === 100}
          onChange={(event) =>
            void onChange(event.currentTarget.checked ? 100 : 0)
          }
        />
      </Group>
    );
  }

  return (
    <Slider
      thumbLabel="Level"
      disabled={disabled}
      value={draggedValue ?? value}
      onChange={setDraggedValue}
      onChangeEnd={(level) => {
        void onChange(level).finally(() =>
          setDraggedValue((current) => (current === level ? null : current)),
        );
      }}
      label={(level) => `${level}%`}
      size="xl"
      color="blue"
      marks={[
        { value: 20, label: "20%" },
        { value: 50, label: "50%" },
        { value: 80, label: "80%" },
      ]}
    />
  );
}
