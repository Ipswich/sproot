import { useState } from "react";
import { ActionIcon, Menu, Text } from "@mantine/core";
import { IconLogout, IconPassword, IconUser } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { logoutAsync } from "../../requests/authentication";
import { LOGIN_PATH } from "../../session/loginRedirect";
import { useSession } from "../../session/useSession";
import ChangePasswordModal from "./ChangePasswordModal";

/** The logged-in user's menu. Renders nothing while authentication is off. */
export default function AccountMenu() {
  const { user } = useSession();
  const [passwordModalOpened, setPasswordModalOpened] = useState(false);
  const logoutMutation = useMutation({
    mutationFn: logoutAsync,
    onSuccess: () => window.location.assign(LOGIN_PATH),
  });

  if (!user) {
    return null;
  }

  return (
    <>
      <ChangePasswordModal
        opened={passwordModalOpened}
        onClose={() => setPasswordModalOpened(false)}
      />
      <Menu position="top" withArrow>
        <Menu.Target>
          <ActionIcon
            variant="default"
            size="xl"
            radius="xl"
            aria-label={`Account: ${user.username}`}
          >
            <IconUser stroke={1.5} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>
            {user.username} ({user.role})
          </Menu.Label>
          <Menu.Item
            leftSection={<IconPassword size={16} />}
            onClick={() => setPasswordModalOpened(true)}
          >
            Change password
          </Menu.Item>
          <Menu.Item
            leftSection={<IconLogout size={16} />}
            closeMenuOnClick={false}
            disabled={logoutMutation.isPending}
            onClick={() => logoutMutation.mutate()}
          >
            Log out
          </Menu.Item>
          {logoutMutation.isError ? (
            <Text c="red" size="xs" px="sm" pb="xs" role="alert">
              {logoutMutation.error.message}
            </Text>
          ) : null}
        </Menu.Dropdown>
      </Menu>
    </>
  );
}
