import { useState } from "react";
import {
  Alert,
  Anchor,
  Button,
  Center,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useMutation } from "@tanstack/react-query";
import { useLoaderData, useRevalidator } from "react-router-dom";
import type { IAuthenticationSession } from "@sproot/common/authentication/IUser";
import { loginAsync } from "../../requests/authentication";
import { readReturnTo } from "../../session/loginRedirect";
import AppTheme from "../../shell/AppTheme";

export default function Login() {
  const { passwordOnly } = useLoaderData() as IAuthenticationSession;
  const revalidator = useRevalidator();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const loginMutation = useMutation({
    mutationFn: () =>
      loginAsync(passwordOnly ? { password } : { username, password }),
    onSuccess: () =>
      window.location.assign(readReturnTo(window.location.search)),
    // The username field may have to appear, or go away, if users were added or deleted meanwhile.
    onError: () => revalidator.revalidate(),
  });

  return (
    <AppTheme>
      <Center mih="100dvh" p="md">
        <Stack w="100%" maw={380}>
          <HttpsNotice />
          <Paper withBorder shadow="xs" radius="lg" p="xl">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                loginMutation.mutate();
              }}
            >
              <Stack>
                <Title order={1} ta="center">
                  Sproot
                </Title>
                {passwordOnly ? null : (
                  <TextInput
                    label="Username"
                    name="username"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoFocus
                    required
                    value={username}
                    onChange={(event) => setUsername(event.currentTarget.value)}
                  />
                )}
                <PasswordInput
                  label="Password"
                  name="password"
                  autoComplete="current-password"
                  autoFocus={passwordOnly}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.currentTarget.value)}
                />
                {loginMutation.isError ? (
                  <Text c="red" size="sm" role="alert">
                    {loginMutation.error.message}
                  </Text>
                ) : null}
                <Button
                  type="submit"
                  loading={loginMutation.isPending || loginMutation.isSuccess}
                >
                  Log in
                </Button>
              </Stack>
            </form>
          </Paper>
        </Stack>
      </Center>
    </AppTheme>
  );
}

/**
 * Shown over plain HTTP, except on localhost, which browsers treat as secure, and on the dev
 * server, which has no HTTPS.
 */
function HttpsNotice() {
  if (window.isSecureContext || import.meta.env.DEV) {
    return null;
  }
  const { hostname, pathname, search } = window.location;
  return (
    <Alert color="yellow" variant="light">
      Consider upgrading to{" "}
      <Anchor inherit href={`https://${hostname}${pathname}${search}`}>
        HTTPS
      </Anchor>{" "}
      (end-to-end encryption)
    </Alert>
  );
}
