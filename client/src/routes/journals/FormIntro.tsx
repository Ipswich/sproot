import { Paper, Stack, Text } from "@mantine/core";

/** What a dialog is for, shown at its top. */
export default function FormIntro({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <Paper withBorder radius="lg" p={{ base: "sm", sm: "md" }}>
      <Stack gap="xs">
        <Text fw={600}>{title}</Text>
        <Text size="sm" c="dimmed">
          {description}
        </Text>
      </Stack>
    </Paper>
  );
}
