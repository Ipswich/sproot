import { useState } from "react";
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Group,
  Paper,
  Stack,
  Text,
} from "@mantine/core";
import { IconPencil, IconPlus } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { IUser } from "@sproot/common/authentication/IUser";
import ConfirmDeleteButton from "../../../components/ConfirmDeleteButton";
import { deleteUserAsync, getUsersAsync } from "../../../requests/users";
import { useHasRole, useSession } from "../../../session/useSession";
import UserModal from "./UserModal";
import { ROLE_COLORS } from "./roles";

export default function UserSettings() {
  const queryClient = useQueryClient();
  const session = useSession();
  const isAdmin = useHasRole("admin");
  const [modal, setModal] = useState<{ opened: boolean; user?: IUser }>({
    opened: false,
  });

  const usersQuery = useQuery({
    queryKey: ["users"],
    queryFn: () => getUsersAsync(),
    enabled: session.authenticationEnabled && isAdmin,
  });

  const onChanged = async (id?: number) => {
    if (id !== undefined && id === session.user?.id) {
      window.location.reload();
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["users"] });
  };

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteUserAsync(id),
    onSuccess: (_data, id) => onChanged(id),
  });

  if (!session.authenticationEnabled) {
    return (
      <Alert color="gray" variant="light" title="Authentication is off">
        Anyone who can open Sproot has full access. Users can be managed once
        authentication is turned on for the Sproot server; the documentation
        explains how.
      </Alert>
    );
  }

  if (!isAdmin) {
    return (
      <Alert color="gray" variant="light" title="Admins only">
        Only admins can manage users. To change your own password, use the
        account button at the bottom of the menu.
      </Alert>
    );
  }

  const users = usersQuery.data ?? [];

  return (
    <Stack gap="lg">
      <UserModal
        opened={modal.opened}
        user={modal.user}
        onSaved={onChanged}
        onClose={() => setModal((current) => ({ ...current, opened: false }))}
      />
      <Paper withBorder shadow="xs" radius="lg" p="lg">
        <Stack gap="md">
          <Group justify="space-between" align="center" wrap="wrap">
            <Box>
              <Text fw={600}>Users</Text>
              <Text size="sm" c="dimmed">
                Who can log in, and what they can do. With a single user,
                logging in only takes a password.
              </Text>
            </Box>
            <Button
              variant="light"
              leftSection={<IconPlus size={16} />}
              onClick={() => setModal({ opened: true })}
            >
              Add user
            </Button>
          </Group>

          {usersQuery.isError ? (
            <Text c="red" size="sm">
              {usersQuery.error.message}
            </Text>
          ) : null}
          {deleteMutation.isError ? (
            <Text c="red" size="sm" role="alert">
              {deleteMutation.error.message}
            </Text>
          ) : null}

          <Stack gap="sm">
            {users.map((user) => (
              <Paper key={user.id} withBorder radius="md" p="sm">
                <Group justify="space-between" wrap="nowrap">
                  <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                    <Group gap="xs">
                      <Text fw={500} style={{ overflowWrap: "anywhere" }}>
                        {user.username}
                      </Text>
                      <Badge
                        variant="light"
                        radius="sm"
                        color={ROLE_COLORS[user.role]}
                      >
                        {user.role}
                      </Badge>
                      {user.id === session.user?.id ? (
                        <Badge variant="light" color="gray" radius="sm">
                          You
                        </Badge>
                      ) : null}
                    </Group>
                    {user.email ? (
                      <Text
                        size="xs"
                        c="dimmed"
                        style={{ overflowWrap: "anywhere" }}
                      >
                        {user.email}
                      </Text>
                    ) : null}
                  </Stack>
                  <Group gap="xs" wrap="nowrap">
                    <ActionIcon
                      variant="light"
                      size="lg"
                      radius="xl"
                      aria-label={`Edit ${user.username}`}
                      onClick={() => setModal({ opened: true, user })}
                    >
                      <IconPencil size={16} />
                    </ActionIcon>
                    <ConfirmDeleteButton
                      kind="icon"
                      actionIconProps={{
                        variant: "light",
                        size: "lg",
                        radius: "xl",
                      }}
                      onConfirm={() => deleteMutation.mutate(user.id)}
                    />
                  </Group>
                </Group>
              </Paper>
            ))}
          </Stack>
        </Stack>
      </Paper>
    </Stack>
  );
}
