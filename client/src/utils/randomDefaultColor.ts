import { DefaultColors } from "./defaultColors";

export function randomDefaultColor(): string {
  return (
    DefaultColors[Math.floor(Math.random() * DefaultColors.length)] ??
    DefaultColors[0]
  );
}
