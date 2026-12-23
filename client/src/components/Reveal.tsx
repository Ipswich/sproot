import { Box, Collapse } from "@mantine/core";
import type { ReactNode } from "react";

interface RevealProps {
  expanded: boolean;
  children: ReactNode;
  /** Space above the content, which slides along with it. */
  pt?: string;
}

/** Slides content in and out. Content that is hidden is not rendered. */
export default function Reveal({ expanded, children, pt }: RevealProps) {
  return (
    <Collapse
      expanded={expanded}
      transitionDuration={220}
      transitionTimingFunction="ease"
      keepMounted={false}
    >
      <Box pt={pt ?? 0}>{children}</Box>
    </Collapse>
  );
}
