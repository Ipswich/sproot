import { Slider, Switch } from "@mantine/core";
import classes from "./StateCard.module.css";

interface ManualControlProps {
  isPwm: boolean;
  value: number;
  disabled: boolean;
  /** Called with each level that the slider passes while it is dragged. */
  onDrag: (value: number) => void;
  onChange: (value: number) => void;
}

/** A slider for a dimmable output, or a switch for one that is only on or off. */
export default function ManualControl({
  isPwm,
  value,
  disabled,
  onDrag,
  onChange,
}: ManualControlProps) {
  if (!isPwm) {
    return (
      <Switch
        size="xl"
        className={classes["switch"] ?? ""}
        aria-label="Power"
        disabled={disabled}
        onLabel="On"
        offLabel="Off"
        withThumbIndicator={false}
        checked={value === 100}
        onChange={(event) => onChange(event.currentTarget.checked ? 100 : 0)}
      />
    );
  }

  return (
    <Slider
      thumbLabel="Level"
      disabled={disabled}
      value={value}
      onChange={onDrag}
      onChangeEnd={onChange}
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
