import { Button, Group, Paper, Stack, Text, TextInput } from "@mantine/core";
import type { ISubcontroller } from "@sproot/common/system/ISubcontroller";
import { type FormEvent, useState } from "react";
import ConfirmDeleteButton from "../../../components/ConfirmDeleteButton";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import {
  deleteSubcontrollerAsync,
  renameSubcontrollerAsync,
  subcontrollersQuery,
} from "../../../requests/subcontrollers";
import { useDeviceMutation } from "../shared/useDeviceMutation";
import { ConnectionStatusPanel } from "./ConnectionStatusPanel";
import UpdateFirmwareContainer from "./UpdateFirmwareContainer";

const BUTTON_WIDTH = { base: "100%", sm: "auto" };

interface SubcontrollerFormProps {
  subcontroller: ISubcontroller;
  onDone: () => void;
  onSetUp: (options: { flash: boolean }) => void;
}

export default function SubcontrollerForm({
  subcontroller: { id, name: savedName },
  onDone,
  onSetUp,
}: SubcontrollerFormProps) {
  const [name, setName] = useState(savedName);
  const rename = useDeviceMutation(
    subcontrollersQuery.queryKey,
    (newName: string) => renameSubcontrollerAsync(id, newName),
  );
  const remove = useDeviceMutation(
    subcontrollersQuery.queryKey,
    deleteSubcontrollerAsync,
  );
  const isBusy = rename.isPending || remove.isPending;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    rename.mutate(name, { onSuccess: onDone });
  };

  return (
    <form onSubmit={submit}>
      <Stack gap="md">
        <Paper withBorder radius="lg" p={{ base: "md", sm: "lg" }}>
          <Stack gap="xs">
            <Text fw={600}>{savedName}</Text>
            <Text size="sm" c="dimmed">
              Rename this device and manage firmware updates from the same
              place.
            </Text>
          </Stack>
        </Paper>
        <Paper withBorder radius="md" p="md">
          <TextInput
            maxLength={64}
            label="Name"
            placeholder={savedName}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </Paper>
        <ConnectionStatusPanel id={id} onSetUp={onSetUp} />
        <UpdateFirmwareContainer
          id={id}
          onFlash={() => onSetUp({ flash: true })}
        />
        <RequestErrorAlert title="Could not save" error={rename.error} />
        <RequestErrorAlert title="Could not delete" error={remove.error} />
        <Group justify="space-between" mt="xs" wrap="wrap">
          <Button
            variant="light"
            type="submit"
            disabled={isBusy}
            w={BUTTON_WIDTH}
          >
            Save Changes
          </Button>
          <ConfirmDeleteButton
            disabled={isBusy}
            buttonProps={{ variant: "light", w: BUTTON_WIDTH }}
            onConfirm={() => remove.mutate(id, { onSuccess: onDone })}
          />
        </Group>
      </Stack>
    </form>
  );
}
