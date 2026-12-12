import { DefaultColors } from "@sproot/common/utility/Constants";

/** Picks a random color from the default palette. */
export function randomDefaultColor(): string {
  return (
    DefaultColors[Math.floor(Math.random() * DefaultColors.length)] ??
    DefaultColors[0]
  );
}
