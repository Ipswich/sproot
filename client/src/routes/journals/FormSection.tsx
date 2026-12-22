import { Paper, Stack, Text } from "@mantine/core";
import type { ReactNode } from "react";

/** A bordered group of fields in a dialog. */
export default function FormSection({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <Paper withBorder radius="md" p="sm">
      <Stack gap="sm">
        {title ? (
          <Text fw={600} size="sm">
            {title}
          </Text>
        ) : null}
        {children}
      </Stack>
    </Paper>
  );
}
