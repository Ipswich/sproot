import { Alert, Badge, Group, Stack, Text } from "@mantine/core";
import {
  getOutputActionPrecedenceColor,
  type OutputActionPrecedence,
} from "@sproot/common/automation/OutputActionPrecedence";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";

interface PrecedenceConflictAlertProps {
  automationId: number;
  output: Pick<IOutputBase, "name" | "actionWarnings">;
  precedence: OutputActionPrecedence;
}

/** Names the other automations that control the output at the same precedence, if there are any. */
export default function PrecedenceConflictAlert({
  automationId,
  output,
  precedence,
}: PrecedenceConflictAlertProps) {
  const otherAutomations = output.actionWarnings
    .filter((warning) => warning.precedence === precedence)
    .flatMap((warning) => warning.actions)
    .filter((action) => action.automationId !== automationId);
  if (otherAutomations.length === 0) {
    return null;
  }

  return (
    <Alert
      color="yellow"
      variant="light"
      title="Potential precedence conflict"
      mt="xs"
    >
      <Stack gap="xs" ta="left">
        <Text size="sm">
          {otherAutomations.length === 1
            ? "Another automation also controls"
            : "Other automations also control"}{" "}
          {output.name ?? "this output"} at{" "}
          <Text
            inherit
            c={getOutputActionPrecedenceColor(precedence)}
            span
            fw={600}
          >
            {precedence}
          </Text>{" "}
          precedence.
        </Text>
        <Group gap="xs">
          {otherAutomations.map((action) => (
            <Badge
              key={action.automationId}
              variant="outline"
              color="yellow"
              radius="sm"
            >
              {action.automationName}
            </Badge>
          ))}
        </Group>
        <Text size="sm">
          If the automations request different states, none of their actions
          will be applied.
        </Text>
      </Stack>
    </Alert>
  );
}
