import { Box } from "@mantine/core";
import { IconPlus, IconX } from "@tabler/icons-react";

/** A plus that turns into a cross while the builder it toggles is open. */
export default function BuilderToggleIcon({ opened }: { opened: boolean }) {
  return (
    <Box style={{ position: "relative", width: 16, height: 16 }}>
      <IconPlus
        size={16}
        style={{
          position: "absolute",
          inset: 0,
          opacity: opened ? 0 : 1,
          transform: `rotate(${opened ? 90 : 0}deg) scale(${opened ? 0.7 : 1})`,
          transition: "opacity 150ms ease, transform 150ms ease",
        }}
      />
      <IconX
        size={16}
        style={{
          position: "absolute",
          inset: 0,
          opacity: opened ? 1 : 0,
          transform: `rotate(${opened ? 0 : -90}deg) scale(${opened ? 1 : 0.7})`,
          transition: "opacity 150ms ease, transform 150ms ease",
        }}
      />
    </Box>
  );
}
