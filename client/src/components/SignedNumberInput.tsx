import { NumberInput, type NumberInputProps } from "@mantine/core";

/** A number input that can be negative. The number keyboard of an iPhone has no minus key, so it gets the full one. */
export default function SignedNumberInput(props: NumberInputProps) {
  const isIPhone = /iPhone|iPod/.test(navigator.platform);
  return (
    <NumberInput
      {...props}
      {...(isIPhone ? { attributes: { input: { inputMode: "text" } } } : {})}
    />
  );
}
