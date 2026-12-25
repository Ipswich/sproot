import { Button, Modal, Stack } from "@mantine/core";
import type { UseMutationResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import FormButtons from "./FormButtons";
import RequestErrorAlert from "./RequestErrorAlert";

interface ConfirmModalProps {
  opened: boolean;
  title: string;
  errorTitle: string;
  /** What confirming does. The dialog stays open with the reason when it fails. */
  mutation: UseMutationResult<unknown, Error, void>;
  onClose: () => void;
  /** What to know before confirming. */
  children?: ReactNode;
}

export default function ConfirmModal({
  opened,
  title,
  errorTitle,
  mutation,
  onClose,
  children,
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
        {children}
        <RequestErrorAlert title={errorTitle} error={mutation.error} />
        <FormButtons
          negative={
            <Button variant="light" color="red" onClick={close}>
              Cancel
            </Button>
          }
          positive={
            <Button
              variant="light"
              color="grape"
              loading={mutation.isPending}
              onClick={() => mutation.mutate(undefined, { onSuccess: close })}
            >
              Confirm
            </Button>
          }
        />
      </Stack>
    </Modal>
  );
}
