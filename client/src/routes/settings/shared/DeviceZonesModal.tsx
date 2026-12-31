import {
  ActionIcon,
  Group,
  Paper,
  ScrollArea,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import type { SDBDeviceZone } from "@sproot/common/database/SDBDeviceZone";
import { IconDeviceFloppy, IconPlus } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import ConfirmDeleteButton from "../../../components/ConfirmDeleteButton";
import FormModal from "../../../components/FormModal";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import {
  addDeviceZoneAsync,
  deleteDeviceZoneAsync,
  deviceZonesQuery,
  updateDeviceZoneAsync,
} from "../../../requests/deviceZones";
import { outputsQuery } from "../../../requests/outputs";
import { sensorsQuery } from "../../../requests/sensors";
import { sortNamedItems } from "../../common/sort";

const ACTION_ICON_PROPS = {
  variant: "light",
  radius: "xl",
  size: "lg",
} as const;

interface DeviceZonesModalProps {
  modalOpened: boolean;
  closeModal: () => void;
}

export default function DeviceZonesModal({
  modalOpened,
  closeModal,
}: DeviceZonesModalProps) {
  return (
    <FormModal
      size="md"
      opened={modalOpened}
      onClose={closeModal}
      title="Manage Device Zones"
    >
      <DeviceZones />
    </FormModal>
  );
}

function DeviceZones() {
  const zonesQuery = useQuery(deviceZonesQuery);

  return (
    <Stack gap="md">
      <Paper withBorder radius="lg" p={{ base: "md", sm: "lg" }}>
        <Stack gap="xs">
          <Text fw={600}>Device zones</Text>
          <Text size="sm" c="dimmed">
            Organize sensors and outputs into location-based groups for cleaner
            filtering and layout.
          </Text>
        </Stack>
      </Paper>
      <NewZone />
      <RequestErrorAlert
        title="Could not load the zones"
        error={zonesQuery.error}
      />
      <ScrollArea mah={{ sm: 420 }}>
        <Stack gap="sm">
          {sortNamedItems(zonesQuery.data ?? [], {
            by: "name",
            direction: "asc",
          }).map((zone) => (
            <ZoneRow key={zone.id} zone={zone} />
          ))}
        </Stack>
      </ScrollArea>
    </Stack>
  );
}

function NewZone() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const addZone = useMutation({
    mutationFn: addDeviceZoneAsync,
    onSuccess: () => setName(""),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: deviceZonesQuery.queryKey }),
  });

  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="sm">
        <Text fw={600} size="sm">
          Add zone
        </Text>
        <Group align="flex-end" wrap="nowrap">
          <TextInput
            style={{ flex: 1 }}
            aria-label="New zone name"
            placeholder="Example: Seedling Shelf"
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <ActionIcon
            {...ACTION_ICON_PROPS}
            aria-label="Add zone"
            disabled={!name.trim() || addZone.isPending}
            onClick={() => addZone.mutate(name.trim())}
          >
            <IconPlus size={18} />
          </ActionIcon>
        </Group>
        <RequestErrorAlert
          title="Could not add the zone"
          error={addZone.error}
        />
      </Stack>
    </Paper>
  );
}

function ZoneRow({ zone }: { zone: SDBDeviceZone }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const name = draft ?? zone.name;
  const reloadZones = () =>
    queryClient.invalidateQueries({ queryKey: deviceZonesQuery.queryKey });

  const renameZone = useMutation({
    mutationFn: (newName: string) =>
      updateDeviceZoneAsync({ ...zone, name: newName }),
    onSuccess: async () => {
      await reloadZones();
      setDraft((current) => (current === draft ? null : current));
    },
    onError: reloadZones,
  });
  const deleteZone = useMutation({
    mutationFn: () => deleteDeviceZoneAsync(zone.id),
    onSettled: () =>
      Promise.all(
        [deviceZonesQuery, outputsQuery, sensorsQuery].map(({ queryKey }) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });
  const isBusy = renameZone.isPending || deleteZone.isPending;

  return (
    <Paper withBorder radius="md" p="sm">
      <Stack gap="sm">
        <Group align="flex-end" wrap="nowrap">
          <TextInput
            style={{ flex: 1 }}
            aria-label={`Name of zone ${zone.id}`}
            value={name}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          <Group gap="xs" wrap="nowrap">
            <ActionIcon
              {...ACTION_ICON_PROPS}
              aria-label={`Save zone ${zone.id}`}
              disabled={!name.trim() || isBusy}
              onClick={() => renameZone.mutate(name.trim())}
            >
              <IconDeviceFloppy size={18} />
            </ActionIcon>
            <ConfirmDeleteButton
              kind="icon"
              disabled={renameZone.isPending}
              loading={deleteZone.isPending}
              actionIconProps={ACTION_ICON_PROPS}
              onConfirm={() => deleteZone.mutate()}
            />
          </Group>
        </Group>
        <RequestErrorAlert
          title="Could not save the zone"
          error={renameZone.error}
        />
        <RequestErrorAlert
          title="Could not delete the zone"
          error={deleteZone.error}
        />
      </Stack>
    </Paper>
  );
}
