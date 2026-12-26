import { useState } from "react";
import FormButtons from "../../../components/FormButtons";
import {
  Alert,
  Button,
  Modal,
  PasswordInput,
  Select,
  Stack,
  TextInput,
} from "@mantine/core";
import { useMutation } from "@tanstack/react-query";
import type { IUser } from "@sproot/common/authentication/IUser";
import {
  isUserRole,
  USER_ROLES,
  type UserRole,
} from "@sproot/common/authentication/UserRole";
import { addUserAsync, updateUserAsync } from "../../../requests/users";
import { ROLE_DESCRIPTIONS } from "./roles";

interface UserModalProps {
  opened: boolean;
  user: IUser | undefined;
  onSaved: (id: number) => Promise<void>;
  onClose: () => void;
}

export default function UserModal({
  opened,
  user,
  onSaved,
  onClose,
}: UserModalProps) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={user ? "Edit user" : "Add user"}
      centered
    >
      <UserForm user={user} onSaved={onSaved} onDone={onClose} />
    </Modal>
  );
}

function UserForm({
  user,
  onSaved,
  onDone,
}: Pick<UserModalProps, "user" | "onSaved"> & { onDone: () => void }) {
  const [username, setUsername] = useState(user?.username ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [role, setRole] = useState<UserRole>(user?.role ?? "viewer");
  const [password, setPassword] = useState("");

  const saveMutation = useMutation({
    mutationFn: () => {
      const fields = { username, email: email.trim() || null, role };
      return user
        ? updateUserAsync(user.id, { ...fields, ...(password && { password }) })
        : addUserAsync({ ...fields, password });
    },
    onSuccess: async (saved) => {
      await onSaved(saved.id);
      onDone();
    },
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        saveMutation.mutate();
      }}
    >
      <Stack>
        <TextInput
          label="Username"
          autoCapitalize="none"
          maxLength={32}
          required
          value={username}
          onChange={(event) => setUsername(event.currentTarget.value)}
        />
        <TextInput
          label="Email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.currentTarget.value)}
        />
        <Select
          label="Role"
          description={ROLE_DESCRIPTIONS[role]}
          allowDeselect={false}
          data={[...USER_ROLES]}
          value={role}
          onChange={(value) => {
            if (isUserRole(value)) {
              setRole(value);
            }
          }}
        />
        <PasswordInput
          label={user ? "New password" : "Password"}
          description={
            user
              ? "Leave empty to keep the current one. A new password logs the user out."
              : "At least 8 characters."
          }
          autoComplete="new-password"
          minLength={8}
          required={!user}
          value={password}
          onChange={(event) => setPassword(event.currentTarget.value)}
        />
        {saveMutation.isError ? (
          <Alert color="red" variant="light" title="Not saved">
            {saveMutation.error.message}
          </Alert>
        ) : null}
        <FormButtons
          negative={
            <Button variant="default" onClick={onDone}>
              Cancel
            </Button>
          }
          positive={
            <Button type="submit" loading={saveMutation.isPending}>
              Save
            </Button>
          }
        />
      </Stack>
    </form>
  );
}
