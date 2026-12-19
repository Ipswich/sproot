import { Alert, Badge, Code, Group, Text, Tooltip } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";

const EXPLANATION =
  "They refer to a sensor, output or condition that no longer exists, and are sent as [missing …]. Remove them, or insert the value again from Insert value.";

/** Warns that a notification's templates refer to sensors, outputs or conditions that were deleted. */
export function MissingPlaceholdersAlert({
  placeholders,
}: {
  placeholders: string[];
}) {
  return (
    <Alert
      color="orange"
      variant="light"
      icon={<IconAlertTriangle size={16} />}
      title={
        placeholders.length === 1
          ? "One value can't be filled in"
          : `${placeholders.length} values can't be filled in`
      }
    >
      <Group gap={6} mb={6}>
        {placeholders.map((placeholder) => (
          <Code key={placeholder}>{placeholder}</Code>
        ))}
      </Group>
      <Text size="sm">{EXPLANATION}</Text>
    </Alert>
  );
}

/** A compact form of `MissingPlaceholdersAlert` for lists. */
export function MissingPlaceholdersBadge({
  placeholders,
}: {
  placeholders: string[];
}) {
  return (
    <Tooltip
      multiline
      w={300}
      label={`${placeholders.join(", ")}. ${EXPLANATION}`}
    >
      <Badge
        variant="light"
        color="orange"
        radius="sm"
        leftSection={<IconAlertTriangle size={12} />}
      >
        Refers to deleted items
      </Badge>
    </Tooltip>
  );
}
