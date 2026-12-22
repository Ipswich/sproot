import {
  Badge,
  Group,
  Loader,
  Paper,
  Progress,
  Stack,
  Text,
  ThemeIcon,
} from "@mantine/core";
import { IconCheck, IconCircle, IconX } from "@tabler/icons-react";
import { CONNECTION_STATE_PRESENTATION } from "../esp32/connectionStates";
import {
  SETUP_STEP_LABELS,
  SETUP_STEPS,
  type SetupStep,
} from "../esp32/runSetup";
import type { SetupProgress } from "./useESP32Setup";

type StepState = "pending" | "active" | "done" | "failed";

interface SetupStepsProps {
  progress: SetupProgress;
  /** How setup ended, or null while it runs. */
  outcome: "succeeded" | "failed" | null;
}

/** The steps of setting up a device, with how far it is. */
export default function SetupSteps({ progress, outcome }: SetupStepsProps) {
  const { step, flash, notice, flashProgress, identity, connectionStatus } =
    progress;
  const visibleSteps = SETUP_STEPS.filter(
    (candidate) => candidate !== "flash" || flash,
  );
  const activeIndex = step ? visibleSteps.indexOf(step) : -1;
  const stateOf = (candidate: SetupStep, index: number): StepState => {
    if (outcome === "succeeded" || index < activeIndex) {
      return "done";
    }
    if (candidate !== step) {
      return "pending";
    }
    return outcome === "failed" ? "failed" : "active";
  };

  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="xs">
        {visibleSteps.map((candidate, index) => {
          const state = stateOf(candidate, index);
          return (
            <Group key={candidate} gap="sm" wrap="nowrap">
              <StepIcon state={state} />
              <Text
                size="sm"
                fw={state === "active" ? 600 : 400}
                {...(state === "pending" ? { c: "dimmed" } : {})}
              >
                {SETUP_STEP_LABELS[candidate]}
              </Text>
              {candidate === "identify" && identity && (
                <Text size="xs" c="dimmed">
                  {identity.hostName}, firmware {identity.version}
                  {identity.ssid ? `, Wi-Fi ${identity.ssid}` : ""}
                </Text>
              )}
              {candidate === "connect" &&
                state === "active" &&
                connectionStatus && (
                  <Badge
                    variant="light"
                    color={
                      CONNECTION_STATE_PRESENTATION[connectionStatus.state]
                        .color
                    }
                  >
                    {
                      CONNECTION_STATE_PRESENTATION[connectionStatus.state]
                        .label
                    }
                  </Badge>
                )}
            </Group>
          );
        })}
        {step === "flash" && outcome === null && (
          <Progress value={flashProgress} animated mt="xs" />
        )}
        {notice && (
          <Text size="sm" c="dimmed">
            {notice}
          </Text>
        )}
      </Stack>
    </Paper>
  );
}

function StepIcon({ state }: { state: StepState }) {
  switch (state) {
    case "done":
      return (
        <ThemeIcon size="sm" radius="xl" color="green" variant="light">
          <IconCheck size={14} />
        </ThemeIcon>
      );
    case "failed":
      return (
        <ThemeIcon size="sm" radius="xl" color="red" variant="light">
          <IconX size={14} />
        </ThemeIcon>
      );
    case "active":
      return <Loader size={18} />;
    default:
      return (
        <ThemeIcon size="sm" radius="xl" color="gray" variant="subtle">
          <IconCircle size={14} />
        </ThemeIcon>
      );
  }
}
