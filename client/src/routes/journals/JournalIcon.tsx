import type { SDBJournal } from "@sproot/common/database/SDBJournal";
import type { ElementType } from "react";
import { getIcon } from "./utils/getIcon";
import { readableTextColor } from "./utils/readableTextColor";

/** The icon of a journal on its color. Nothing when the journal has none. */
export default function JournalIcon({
  journal: { icon, color },
  size,
}: {
  journal: SDBJournal;
  size: number;
}) {
  const background = color ?? "#f1f3f5";
  const Icon = getIcon(icon ?? "NullIcon") as ElementType | null;

  return icon ? (
    <div
      style={{
        width: size,
        height: size,
        display: "grid",
        placeItems: "center",
        borderRadius: 8,
        background,
        flexShrink: 0,
      }}
    >
      {Icon ? (
        <Icon size={size / 2} color={readableTextColor(background)} />
      ) : null}
    </div>
  ) : null;
}
