import {
  Alert,
  Badge,
  Group,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  rem,
} from "@mantine/core";
import { getOutputActionPrecedenceColor } from "@sproot/common/automation/OutputActionPrecedence";
import {
  ControlMode,
  type IOutputBase,
  type OutputActionConflict,
  type OutputActionParticipant,
} from "@sproot/common/outputs/IOutputBase";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import {
  setOutputControlModeAsync,
  setOutputManualStateAsync,
} from "../../../requests/outputs";
import ManualControl from "./ManualControl";
import { StatsRing } from "./StatsRing";
import { useOutputMutation } from "./useOutputMutation";
import { useHasRole } from "../../../session/useSession";

export default function StateCard({ output }: { output: IOutputBase }) {
  const canControl = useHasRole("operator");
  const modeMutation = useOutputMutation((mode: ControlMode) =>
    setOutputControlModeAsync(output.id, mode),
  );
  const valueMutation = useOutputMutation((value: number) =>
    setOutputManualStateAsync(output.id, value),
  );
  const controlMode = modeMutation.isPending
    ? modeMutation.variables
    : output.state.controlMode;
  const manualValue = valueMutation.isPending
    ? valueMutation.variables
    : (output.state.manual.value ?? 0);
  const isManual = controlMode === ControlMode.manual;
  const color = isManual ? "blue" : "teal";

  return (
    <Stack justify="space-around">
      <Group justify="space-around">
        <Paper
          shadow="xs"
          radius="md"
          withBorder
          my="4"
          p="sm"
          w="100%"
          maw={rem(360)}
        >
          <Stack gap="sm">
            <Group justify="space-between" h="80" wrap="nowrap">
              <SegmentedControl
                w={rem(140)}
                miw={rem(108)}
                styles={{
                  root: {
                    outline: `1px solid var(--mantine-color-${color}-3)`,
                  },
                  label: { whiteSpace: "nowrap" },
                }}
                color={color}
                orientation="vertical"
                value={controlMode}
                data={[
                  { label: "Manual", value: ControlMode.manual },
                  { label: "Automatic", value: ControlMode.automatic },
                ]}
                disabled={modeMutation.isPending || !canControl}
                onChange={(mode) => modeMutation.mutate(mode as ControlMode)}
              />
              <Stack justify="space-around" flex={`1 0 ${rem(132)}`}>
                {isManual ? (
                  <ManualControl
                    isPwm={output.isPwm}
                    value={manualValue}
                    disabled={!canControl}
                    onChange={(value) =>
                      valueMutation.mutateAsync(value).catch(() => undefined)
                    }
                  />
                ) : (
                  <Group justify="space-around">
                    <StatsRing
                      value={output.state.automatic.value}
                      color="teal"
                    />
                  </Group>
                )}
              </Stack>
            </Group>
            <RequestErrorAlert
              title="Unable to change output"
              error={modeMutation.error ?? valueMutation.error}
            />
            {isManual ? null : output.activeConflict ? (
              <ConflictAlert conflict={output.activeConflict} />
            ) : output.state.automatic.value > 0 &&
              output.triggeredBy.length > 0 ? (
              <TriggeredByAlert automations={output.triggeredBy} />
            ) : null}
          </Stack>
        </Paper>
      </Group>
    </Stack>
  );
}

function ConflictAlert({ conflict }: { conflict: OutputActionConflict }) {
  return (
    <Alert color="yellow" variant="light" title="Automation conflict detected">
      <Stack gap={4} ta="left">
        <Text size="sm">
          This output received conflicting{" "}
          <Text
            inherit
            c={getOutputActionPrecedenceColor(conflict.precedence)}
            span
            fw={600}
          >
            {conflict.precedence}
          </Text>{" "}
          precedence requests, so no automatic action was applied.
        </Text>
        {conflict.actions.map(({ automationId, automationName }) => (
          <Badge key={automationId} radius="sm" color="yellow">
            {`• ${automationName}`}
          </Badge>
        ))}
        <Text size="sm">
          Verify the related automations and output actions so they do not
          request different states at the same precedence.
        </Text>
      </Stack>
    </Alert>
  );
}

function TriggeredByAlert({
  automations,
}: {
  automations: OutputActionParticipant[];
}) {
  return (
    <Alert color="green" variant="light">
      <Stack gap={6} ta="left">
        <Text size="sm">Currently triggered automations:</Text>
        <Group gap="xs" wrap="wrap">
          {automations.map(({ automationId, automationName }) => (
            <Badge key={automationId} color="green" radius="sm">
              {`• ${automationName}`}
            </Badge>
          ))}
        </Group>
      </Stack>
    </Alert>
  );
}
