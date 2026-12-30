import { useState } from "react";
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Code,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import {
  IconEye,
  IconEyeOff,
  IconQuestionMark,
  IconDownload,
  type Icon,
} from "@tabler/icons-react";
import {
  connectionStatusQuery,
  firmwareManifestQuery,
  hotspotPasswordQuery,
} from "../../../requests/subcontrollers";
import CopyIconButton from "../../../components/CopyIconButton";
import { CONNECTION_STATE_PRESENTATION } from "./esp32/connectionStates";
import { isFirmwareUpdateAvailable } from "./esp32/firmwareUpdate";

const UNKNOWN_STATE = {
  label: "Unknown",
  color: "gray",
  Icon: IconQuestionMark,
};

const FIRMWARE_UPDATE = {
  label: "Firmware update available",
  color: "orange",
  Icon: IconDownload,
};

/** The connection state and any available firmware update, as icons for one row of the subcontroller list. */
export function ConnectionStatusIndicator({ id }: { id: number }) {
  const statusQuery = useQuery(connectionStatusQuery(id));
  const manifest = useQuery(firmwareManifestQuery).data;
  if (statusQuery.isLoading) {
    return <Loader size="sm" color="gray" />;
  }
  const { data } = statusQuery;
  const presentation = data
    ? CONNECTION_STATE_PRESENTATION[
        data.status?.state ?? (data.online ? "connected" : "unreachable")
      ]
    : UNKNOWN_STATE;
  return (
    <Group gap={4} wrap="nowrap" justify="center">
      <StatusIcon {...presentation} />
      {isFirmwareUpdateAvailable(data, manifest) ? (
        <StatusIcon {...FIRMWARE_UPDATE} />
      ) : null}
    </Group>
  );
}

function StatusIcon({
  label,
  color,
  Icon,
}: {
  label: string;
  color: string;
  Icon: Icon;
}) {
  return (
    <Tooltip
      label={label}
      withArrow
      events={{ hover: true, focus: false, touch: true }}
    >
      <span role="img" aria-label={label}>
        <Icon size="28px" color={`var(--mantine-color-${color}-filled)`} />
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
  const statusQuery = useQuery(connectionStatusQuery(id));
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
                  : "Plug the device into this computer with a USB cable to give it a key and your Wi-Fi credentials."}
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
      </Stack>
    </Paper>
  );
}

function HotspotPassword({ id }: { id: number }) {
  const [revealed, setRevealed] = useState(false);
  const passwordQuery = useQuery({
    ...hotspotPasswordQuery(id),
    enabled: revealed,
  });
  const hotspotPassword = passwordQuery.data?.hotspotPassword;

  return (
    <Stack gap={4}>
      <Text size="sm" fw={500}>
        Hotspot password
      </Text>
      <Text size="xs" c="dimmed">
        When this device can't join Wi-Fi, it will open a setup hotspot
        protected by this password. Flashing over USB will regenerate this.
      </Text>
      <Group gap="xs">
        {!revealed ? (
          <Code>••••••••••••</Code>
        ) : passwordQuery.isLoading ? (
          <Loader size="xs" />
        ) : passwordQuery.isError ? (
          <Text size="sm" c="red">
            {passwordQuery.error.message}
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
          <CopyIconButton
            value={hotspotPassword}
            label="Copy hotspot password"
          />
        )}
      </Group>
    </Stack>
  );
}
