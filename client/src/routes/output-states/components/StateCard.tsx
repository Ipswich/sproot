import {
  Alert,
  Badge,
  Group,
  SegmentedControl,
  Stack,
  Text,
} from "@mantine/core";
import { getOutputActionPrecedenceColor } from "@sproot/common/automation/OutputActionPrecedence";
import {
  ControlMode,
  type IOutputBase,
  type OutputActionConflict,
  type OutputActionParticipant,
} from "@sproot/common/outputs/IOutputBase";
import { useState } from "react";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import {
  setOutputControlModeAsync,
  setOutputManualStateAsync,
} from "../../../requests/outputs";
import { formatPowerValue } from "../../output-power/powerMetrics";
import ManualControl from "./ManualControl";
import classes from "./StateCard.module.css";
import { StatsRing } from "./StatsRing";
import { useOutputMutation } from "./useOutputMutation";
import { useHasRole } from "../../../session/useSession";

export default function StateCard({ output }: { output: IOutputBase }) {
  const [draggedValue, setDraggedValue] = useState<number | null>(null);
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
  const manualValue =
    draggedValue ??
    (valueMutation.isPending
      ? valueMutation.variables
      : (output.state.manual.value ?? 0));
  const isManual = controlMode === ControlMode.manual;
  const conflict = isManual ? null : output.activeConflict;
  const color = isManual ? "blue" : "teal";

  const setManualValue = (value: number) => {
    setDraggedValue(value);
    void valueMutation
      .mutateAsync(value)
      .catch(() => undefined)
      .finally(() =>
        setDraggedValue((current) => (current === value ? null : current)),
      );
  };

  return (
    <div className={classes["card"]}>
      <Stack gap="sm">
        <div className={classes["controls"]}>
          <div>
            <StatsRing
              value={isManual ? manualValue : output.state.automatic.value}
              color={color}
            />
            {output.power ? (
              <Text size="xs" c="dimmed" ta="center">
                {formatPowerValue(output.power.watts, "watts")}
              </Text>
            ) : null}
          </div>
          <div className={classes["settings"]}>
            <SegmentedControl
              className={classes["mode"] ?? ""}
              fullWidth
              styles={{
                root: { outline: `1px solid var(--mantine-color-${color}-3)` },
                label: { paddingInline: 0 },
              }}
              color={color}
              value={controlMode}
              data={[
                { label: "Manual", value: ControlMode.manual },
                { label: "Automatic", value: ControlMode.automatic },
              ]}
              disabled={modeMutation.isPending || !canControl}
              onChange={(mode) => modeMutation.mutate(mode as ControlMode)}
            />
            {conflict ? null : (
              <div className={classes["detail"]}>
                {isManual ? (
                  <ManualControl
                    isPwm={output.isPwm}
                    value={manualValue}
                    disabled={!canControl}
                    onDrag={setDraggedValue}
                    onChange={setManualValue}
                  />
                ) : output.triggeredBy.length > 0 ? (
                  <TriggeredBy automations={output.triggeredBy} />
                ) : (
                  <Text className={classes["idle"]} size="sm" c="dimmed">
                    No active automations
                  </Text>
                )}
              </div>
            )}
          </div>
        </div>
        <RequestErrorAlert
          title="Unable to change output"
          error={modeMutation.error ?? valueMutation.error}
        />
        {conflict ? <ConflictAlert conflict={conflict} /> : null}
      </Stack>
    </div>
  );
}

function ConflictAlert({ conflict }: { conflict: OutputActionConflict }) {
  return (
    <Alert color="yellow" variant="light" title="Automation conflict detected">
      <Stack gap="xs" ta="left">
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
        <Group gap="xs">
          {conflict.actions.map(({ automationId, automationName }) => (
            <Badge key={automationId} radius="sm" color="yellow">
              {automationName}
            </Badge>
          ))}
        </Group>
        <Text size="sm">
          Verify the related automations and output actions so they do not
          request different states at the same precedence.
        </Text>
      </Stack>
    </Alert>
  );
}

function TriggeredBy({
  automations,
}: {
  automations: OutputActionParticipant[];
}) {
  return (
    <Group className={classes["triggeredBy"]} gap="xs">
      <Text size="sm">Triggered by:</Text>
      <Group className={classes["automations"]} gap="xs">
        {automations.map(({ automationId, automationName }) => (
          <Badge key={automationId} color="green" radius="sm">
            {automationName}
          </Badge>
        ))}
      </Group>
    </Group>
  );
}
