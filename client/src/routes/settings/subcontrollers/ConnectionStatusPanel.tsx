import { useState } from "react";
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Code,
  CopyButton,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { IconCheck, IconCopy, IconEye, IconEyeOff } from "@tabler/icons-react";
import { getSubcontrollerHotspotPasswordAsync } from "@sproot/sproot-client/src/requests/requests_v2";
import { useConnectionStatus } from "./esp32/useConnectionStatus";
import { CONNECTION_STATE_PRESENTATION } from "./esp32/connectionStates";

/** The connection state icon for one row of the subcontroller list. */
export function ConnectionStatusIndicator({ id }: { id: number }) {
  const statusQuery = useConnectionStatus(id);
  if (statusQuery.isLoading) {
    return <Loader size="sm" color="gray" />;
  }
  const state =
    statusQuery.data?.status?.state ??
    (statusQuery.data?.online ? "connected" : "unreachable");
  const presentation = CONNECTION_STATE_PRESENTATION[state];
  return (
    <Tooltip label={presentation.label} withArrow>
      <span role="img" aria-label={presentation.label}>
        <presentation.Icon
          size="28px"
          color={`var(--mantine-color-${presentation.color}-filled)`}
        />
      </span>
    </Tooltip>
  );
}

/** The connection state, its meaning and the fix for it, and the hotspot password, for one subcontroller. */
export function ConnectionStatusPanel({
  id,
  onSetUp,
}: {
  id: number;
  onSetUp: (options: { flash: boolean }) => void;
}) {
  const statusQuery = useConnectionStatus(id);
  const status = statusQuery.data?.status;
  const presentation = status
    ? CONNECTION_STATE_PRESENTATION[status.state]
    : undefined;

  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="sm">
        <Group justify="space-between" wrap="wrap">
          <Text fw={600}>Connection</Text>
          {statusQuery.isLoading ? (
            <Loader size="xs" />
          ) : presentation ? (
            <Badge variant="light" color={presentation.color}>
              {presentation.label}
            </Badge>
          ) : (
            <Badge variant="light" color="gray">
              Unknown
            </Badge>
          )}
        </Group>
        {presentation && (
          <Text size="sm" c="dimmed">
            {presentation.description}
          </Text>
        )}
        {status?.detail && status.state !== "connected" && (
          <Text size="xs" c="dimmed">
            Detail: {status.detail}
          </Text>
        )}
        {status && (
          <Text size="xs" c="dimmed">
            Since {new Date(status.since).toLocaleString()}
          </Text>
        )}
        {presentation?.action && (
          <Alert
            color={presentation.color}
            variant="light"
            title={
              presentation.action === "reflash"
                ? "Reflash this device"
                : "Set up this device"
            }
          >
            <Stack gap="xs">
              <Text size="sm">
                {presentation.action === "reflash"
                  ? "Plug the device into this computer with a USB cable to flash the new firmware and adopt it."
                  : "Plug the device into this computer with a USB cable to give it a key and your Wi-Fi details."}
              </Text>
              <Group>
                <Button
                  size="xs"
                  onClick={() =>
                    onSetUp({
                      flash:
                        presentation.action === "reflash" ||
                        status?.state === "notAdopted",
                    })
                  }
                >
                  {presentation.action === "reflash"
                    ? "Reflash over USB"
                    : "Set up over USB"}
                </Button>
              </Group>
            </Stack>
          </Alert>
        )}
        <HotspotPassword id={id} />
        {!presentation?.action && (
          <Group>
            <Button
              size="xs"
              variant="light"
              onClick={() => onSetUp({ flash: false })}
            >
              Set up again over USB
            </Button>
          </Group>
        )}
      </Stack>
    </Paper>
  );
}

function HotspotPassword({ id }: { id: number }) {
  const [revealed, setRevealed] = useState(false);
  const passwordQuery = useQuery({
    queryKey: ["subcontroller-hotspot-password", id],
    queryFn: () => getSubcontrollerHotspotPasswordAsync(id),
    enabled: revealed,
  });
  const hotspotPassword = passwordQuery.data?.hotspotPassword;

  return (
    <Stack gap={4}>
      <Text size="sm" fw={500}>
        Hotspot password
      </Text>
      <Text size="xs" c="dimmed">
        When the device can't join Wi-Fi, it opens a setup hotspot protected by
        this password.
      </Text>
      <Group gap="xs">
        {!revealed ? (
          <Code>••••••••••••</Code>
        ) : passwordQuery.isLoading ? (
          <Loader size="xs" />
        ) : passwordQuery.isError ? (
          <Text size="sm" c="red">
            {(passwordQuery.error as Error).message}
          </Text>
        ) : hotspotPassword ? (
          <Code>{hotspotPassword}</Code>
        ) : (
          <Text size="sm" c="dimmed">
            None yet: the device has not been set up over USB.
          </Text>
        )}
        <Tooltip label={revealed ? "Hide" : "Show"} withArrow>
          <ActionIcon
            variant="subtle"
            aria-label={
              revealed ? "Hide hotspot password" : "Show hotspot password"
            }
            onClick={() => setRevealed((current) => !current)}
          >
            {revealed ? <IconEyeOff size={16} /> : <IconEye size={16} />}
          </ActionIcon>
        </Tooltip>
        {revealed && hotspotPassword && (
          <CopyButton value={hotspotPassword}>
            {({ copied, copy }) => (
              <Tooltip label={copied ? "Copied" : "Copy"} withArrow>
                <ActionIcon
                  variant="subtle"
                  aria-label="Copy hotspot password"
                  onClick={copy}
                >
                  {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                </ActionIcon>
              </Tooltip>
            )}
          </CopyButton>
        )}
      </Group>
    </Stack>
  );
}
