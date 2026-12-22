import { Paper, ScrollArea, Text } from "@mantine/core";
import { useEffect, useRef } from "react";
import type { LogLine } from "./useESP32Setup";

/** What the device and the setup reported, scrolled to the latest line. */
export default function SetupLog({ lines }: { lines: LogLine[] }) {
  const viewport = useRef<HTMLDivElement>(null);

  useEffect(() => {
    viewport.current?.scrollTo({ top: viewport.current.scrollHeight });
  }, [lines]);

  return (
    <Paper
      withBorder
      radius="sm"
      p="xs"
      style={{ background: "var(--mantine-color-dark-8)" }}
    >
      <ScrollArea h={180} viewportRef={viewport}>
        {lines.map((line, index) => (
          <Text
            key={index}
            size="xs"
            ff="monospace"
            c="gray.4"
            style={{ whiteSpace: "pre-wrap" }}
          >
            [{line.time}] {line.text}
          </Text>
        ))}
      </ScrollArea>
    </Paper>
  );
}
