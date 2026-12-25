import { Group } from "@mantine/core";
import type { ReactNode } from "react";

interface FormButtonsProps {
  /** Cancels, closes, resets or deletes. */
  negative?: ReactNode;
  /** Saves, confirms or continues. */
  positive?: ReactNode;
}

/**
 * The buttons at the end of a form or dialog: the negative one on the left edge and the positive one on the right edge,
 * including when there is only one.
 */
export default function FormButtons({ negative, positive }: FormButtonsProps) {
  return (
    <Group>
      {negative}
      {positive ? <Group ml="auto">{positive}</Group> : null}
    </Group>
  );
}
