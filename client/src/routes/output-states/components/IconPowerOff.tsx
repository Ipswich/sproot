import { createReactComponent } from "@tabler/icons-react";

/** Tabler's power icon with a line through it, which Tabler does not have. */
export const IconPowerOff = createReactComponent(
  "outline",
  "power-off",
  "PowerOff",
  [
    ["path", { d: "M6.5 6.4a7.75 7.75 0 1 0 10.98 11", key: "arc-left" }],
    ["path", { d: "M18.9 15.45a7.75 7.75 0 0 0 -1.9 -9.45", key: "arc-right" }],
    ["path", { d: "M12 4v4", key: "stem" }],
    ["path", { d: "M3 3l18 18", key: "slash" }],
  ],
);
