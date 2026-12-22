import {
  Alert,
  Button,
  Group,
  Paper,
  Progress,
  Stack,
  Text,
} from "@mantine/core";
import {
  connectionStatusQuery,
  firmwareManifestQuery,
  firmwareUpdateQuery,
  triggerSubcontrollerFirmwareUpdateAsync,
} from "../../../requests/subcontrollers";
import {
  FirmwareUpdateStatus,
  isNewerFirmwareVersion,
} from "@sproot/common/esp32/FirmwareUpdate";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

/**
 * The device's firmware version and the one Sproot ships, with an update over the device's encrypted connection
 * and a fallback to flashing over USB.
 */
export default function UpdateFirmwareContainer(props: {
  id: number;
  onFlash: () => void;
}) {
  const queryClient = useQueryClient();
  const manifest = useQuery(firmwareManifestQuery).data;
  const connection = useQuery(connectionStatusQuery(props.id)).data;
  const update = useQuery(firmwareUpdateQuery(props.id)).data;
  const updateMutation = useMutation({
    mutationFn: () => triggerSubcontrollerFirmwareUpdateAsync(props.id),
    onSuccess: (update) => {
      queryClient.setQueryData(firmwareUpdateQuery(props.id).queryKey, update);
    },
  });

  const online = connection?.online === true;
  const currentVersion = connection?.version;
  const latestVersion = manifest?.version;
  const updateAvailable =
    currentVersion !== undefined &&
    latestVersion !== undefined &&
    isNewerFirmwareVersion(latestVersion, currentVersion);
  const updating = update?.state === "updating";
  const installed =
    update?.state === "succeeded" && update.version === currentVersion;

  return (
    <Paper px="md" py="md" withBorder radius="md" w={"100%"}>
      <Stack gap="sm">
        <Group justify="space-between" wrap="wrap">
          <div>
            <Text fw={600}>Firmware</Text>
            <Text size="sm" c="dimmed">
              Current version: {currentVersion ?? "Unknown"}
            </Text>
            <Text size="sm" c="dimmed">
              Sproot's version: {latestVersion ?? "Unknown"}
            </Text>
          </div>
          <Group gap="xs">
            <Button
              variant={updateAvailable ? "filled" : "light"}
              disabled={!online || !updateAvailable || updating}
              loading={updateMutation.isPending}
              onClick={() => updateMutation.mutate()}
            >
              Update over the network
            </Button>
            <Button variant="light" onClick={props.onFlash}>
              Flash over USB
            </Button>
          </Group>
        </Group>
        {!online && (
          <Text size="xs" c="dimmed">
            The device must be connected to update over the network. You can
            always flash it over USB.
          </Text>
        )}
        {updateMutation.isError && (
          <Alert color="red" title="The update didn't start">
            {updateMutation.error.message}
          </Alert>
        )}
        {update && !installed && <UpdateProgress update={update} />}
      </Stack>
    </Paper>
  );
}

function UpdateProgress(props: { update: FirmwareUpdateStatus }) {
  const { update } = props;
  switch (update.state) {
    case "updating": {
      const percent =
        update.size && update.received !== undefined
          ? Math.min(100, Math.round((update.received / update.size) * 100))
          : 0;
      return (
        <Stack gap={4}>
          <Text size="sm">
            Updating to {update.version ?? "the new firmware"}: {percent}%
          </Text>
          <Progress value={percent} animated />
        </Stack>
      );
    }
    case "succeeded":
      return (
        <Alert color="green" title="Firmware updated">
          {update.message ??
            `The device installed ${update.version ?? "the new firmware"}.`}
        </Alert>
      );
    case "failed":
      return (
        <Alert color="red" title="The update failed">
          {update.message ?? "The device didn't finish the update."} The device
          keeps running its current firmware.
        </Alert>
      );
    case "idle":
      return null;
  }
}
