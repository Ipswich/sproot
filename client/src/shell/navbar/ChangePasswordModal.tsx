import { useState } from "react";
import FormButtons from "../../components/FormButtons";
import { Alert, Button, Modal, PasswordInput, Stack } from "@mantine/core";
import { useMutation } from "@tanstack/react-query";
import { changeOwnPasswordAsync } from "../../requests/users";

export default function ChangePasswordModal({
  opened,
  onClose,
}: {
  opened: boolean;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title="Change password" centered>
      <ChangePasswordForm onDone={onClose} />
    </Modal>
  );
}

function ChangePasswordForm({ onDone }: { onDone: () => void }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeatedPassword, setRepeatedPassword] = useState("");
  const mutation = useMutation({
    mutationFn: () => changeOwnPasswordAsync(currentPassword, newPassword),
  });
  const isMismatched =
    repeatedPassword !== "" && repeatedPassword !== newPassword;

  if (mutation.isSuccess) {
    return (
      <Stack>
        <Alert color="teal" variant="light" title="Password changed">
          You were logged out everywhere else.
        </Alert>
        <FormButtons positive={<Button onClick={onDone}>Done</Button>} />
      </Stack>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate();
      }}
    >
      <Stack>
        <PasswordInput
          label="Current password"
          autoComplete="current-password"
          required
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.currentTarget.value)}
        />
        <PasswordInput
          label="New password"
          description="At least 8 characters."
          autoComplete="new-password"
          minLength={8}
          required
          value={newPassword}
          onChange={(event) => setNewPassword(event.currentTarget.value)}
        />
        <PasswordInput
          label="Repeat new password"
          autoComplete="new-password"
          required
          value={repeatedPassword}
          onChange={(event) => setRepeatedPassword(event.currentTarget.value)}
          error={isMismatched ? "The passwords are different." : null}
        />
        {mutation.isError ? (
          <Alert color="red" variant="light" title="Not changed">
            {mutation.error.message}
          </Alert>
        ) : null}
        <FormButtons
          positive={
            <Button
              type="submit"
              loading={mutation.isPending}
              disabled={newPassword !== repeatedPassword}
            >
              Change password
            </Button>
          }
        />
      </Stack>
    </form>
  );
}
