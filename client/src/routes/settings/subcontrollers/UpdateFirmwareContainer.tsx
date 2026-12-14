import { Paper, Text, Group, Button, Stack } from "@mantine/core";
import { getFirmwareManifestAsync } from "@sproot/sproot-client/src/requests/requests_v2";
import { useQuery } from "@tanstack/react-query";
import { useConnectionStatus } from "./esp32/useConnectionStatus";

/** The device's firmware version and the one Sproot ships. Updates are flashed over USB. */
export default function UpdateFirmwareContainer(props: {
  id: number;
  onFlash: () => void;
}) {
  const firmwareManifestQuery = useQuery({
    queryKey: ["firmware-manifest"],
    queryFn: getFirmwareManifestAsync,
  });
  const connectionStatusQuery = useConnectionStatus(props.id);

  const currentVersion = connectionStatusQuery.data?.version;
  const latestVersion = firmwareManifestQuery.data?.version;
  const updateAvailable =
    currentVersion !== undefined &&
    latestVersion !== undefined &&
    currentVersion !== latestVersion;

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
          <Button
            variant={updateAvailable ? "filled" : "light"}
            onClick={props.onFlash}
          >
            Flash over USB
          </Button>
        </Group>
        <Text size="xs" c="dimmed">
          Firmware updates over the network aren't available in this version of
          Sproot. To update the firmware, plug the device into this computer and
          flash it over USB.
        </Text>
      </Stack>
    </Paper>
  );
}
