import {
  NumberInput,
  Select,
  type NumberInputProps,
  type SelectProps,
} from "@mantine/core";
import { OPERATOR_OPTIONS } from "../conditionOptions";

export function OperatorSelect(props: Omit<SelectProps, "data" | "label">) {
  return (
    <Select
      required
      allowDeselect={false}
      label="Comparison"
      data={OPERATOR_OPTIONS.map(({ value, label }) => ({ value, label }))}
      {...props}
    />
  );
}

export function HoldTimeInput(
  props: Omit<NumberInputProps, "label" | "suffix">,
) {
  return (
    <NumberInput
      required
      label="Hold time"
      description="Triggers if target value is held for the specified time. Use 0 to trigger immediately."
      step={1}
      allowDecimal={false}
      min={0}
      max={1440}
      suffix={props.value === 1 ? " minute" : " minutes"}
      {...props}
    />
  );
}
