import { DefaultColors } from "@sproot/common/utility/Constants";

export function randomDefaultColor(): string {
  return (
    DefaultColors[Math.floor(Math.random() * DefaultColors.length)] ??
    DefaultColors[0]
  );
}
