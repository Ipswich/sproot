import { Button, Group, Modal, Stack } from "@mantine/core";
import type { UseMutationResult } from "@tanstack/react-query";
import RequestErrorAlert from "./RequestErrorAlert";

interface ConfirmModalProps {
  opened: boolean;
  title: string;
  errorTitle: string;
  /** What confirming does. The dialog stays open with the reason when it fails. */
  mutation: UseMutationResult<unknown, Error, void>;
  onClose: () => void;
}

export default function ConfirmModal({
  opened,
  title,
  errorTitle,
  mutation,
  onClose,
}: ConfirmModalProps) {
  const close = () => {
    onClose();
    mutation.reset();
  };

  return (
    <Modal
      overlayProps={{ backgroundOpacity: 0.55, blur: 3 }}
      centered
      size="xs"
      opened={opened}
      onClose={close}
      title={title}
    >
      <Stack>
        <RequestErrorAlert title={errorTitle} error={mutation.error} />
        <Group justify="space-between">
          <Button variant="light" color="red" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="light"
            color="grape"
            loading={mutation.isPending}
            onClick={() => mutation.mutate(undefined, { onSuccess: close })}
          >
            Confirm
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
