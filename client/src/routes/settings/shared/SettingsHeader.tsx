import { Box, Group, Paper, Text } from "@mantine/core";
import type { ReactNode } from "react";

interface SettingsHeaderProps {
  title: string;
  description: string;
  /** The page's buttons. */
  children: ReactNode;
}

export default function SettingsHeader({
  title,
  description,
  children,
}: SettingsHeaderProps) {
  return (
    <Paper withBorder shadow="xs" radius="lg" p="lg">
      <Group justify="space-between" align="center" gap="md" wrap="wrap">
        <Box>
          <Text fw={600}>{title}</Text>
          <Text size="sm" c="dimmed">
            {description}
          </Text>
        </Box>
        <Group gap="sm">{children}</Group>
      </Group>
    </Paper>
  );
}
