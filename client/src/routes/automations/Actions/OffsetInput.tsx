import { NumberInput } from "@mantine/core";

interface OffsetInputProps {
  offsetMinutes: number | "";
  onChange: (offsetMinutes: number | "") => void;
  error: string | null | undefined;
}

/** Picks how long before or after its event a curve's point is. */
export default function OffsetInput({
  offsetMinutes,
  onChange,
  error,
}: OffsetInputProps) {
  return (
    <NumberInput
      label="Offset"
      style={{ flex: "1 1 90px" }}
      allowDecimal={false}
      step={5}
      suffix=" min"
      placeholder="0 min"
      value={offsetMinutes}
      onChange={(offset) => onChange(typeof offset === "number" ? offset : "")}
      error={error}
    />
  );
}
