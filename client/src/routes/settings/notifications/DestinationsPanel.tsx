import { useHasRole } from "@sproot/sproot-client/src/session/useSession";
import { useState } from "react";
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Code,
  Group,
  Paper,
  Stack,
  Switch,
  Text,
  Tooltip,
} from "@mantine/core";
import { IconPencil, IconPlus, IconSend } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { INotificationDestination } from "@sproot/common/notifications/INotificationDestination";
import ConfirmDeleteButton from "../../../components/ConfirmDeleteButton";
import {
  deleteNotificationDestinationAsync,
  getNotificationDestinationsAsync,
  testNotificationDestinationAsync,
  updateNotificationDestinationAsync,
} from "../../../requests/notifications";
import DestinationModal from "./DestinationModal";
import { SEVERITY_COLORS } from "./severity";

export default function DestinationsPanel({
  deliveryEnabled,
}: {
  deliveryEnabled: boolean;
}) {
  const isAdmin = useHasRole("admin");
  const queryClient = useQueryClient();
  const [modal, setModal] = useState<{
    opened: boolean;
    destination?: INotificationDestination;
  }>({ opened: false });
  const [testResults, setTestResults] = useState<
    Record<number, { ok: boolean; message: string }>
  >({});

  const destinationsQuery = useQuery({
    queryKey: ["notificationDestinations"],
    queryFn: () => getNotificationDestinationsAsync(),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["notificationDestinations"] });

  const enableMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: number; enabled: boolean }) =>
      updateNotificationDestinationAsync(id, { enabled }),
    onSettled: invalidate,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteNotificationDestinationAsync(id),
    onSettled: async () => {
      await invalidate();
      await queryClient.invalidateQueries({
        queryKey: ["notificationActions"],
      });
    },
  });

  const testMutation = useMutation({
    mutationFn: (id: number) => testNotificationDestinationAsync(id),
    onSuccess: (_data, id) =>
      setTestResults((current) => ({
        ...current,
        [id]: { ok: true, message: "Test notification sent." },
      })),
    onError: (error, id) =>
      setTestResults((current) => ({
        ...current,
        [id]: {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        },
      })),
  });

  const destinations = destinationsQuery.data ?? [];

  return (
    <Paper withBorder shadow="xs" radius="lg" p="lg">
      <DestinationModal
        opened={modal.opened}
        destination={modal.destination}
        onClose={() => setModal({ opened: false })}
      />
      <Stack gap="md">
        <Group justify="space-between" align="center" wrap="wrap">
          <Box>
            <Text fw={600}>Destinations</Text>
            <Text size="sm" c="dimmed">
              Where notification actions can send messages outside the app: your
              phone, a chat, email or SMS.
            </Text>
          </Box>
          {isAdmin ? (
            <Button
              variant="light"
              leftSection={<IconPlus size={16} />}
              onClick={() => setModal({ opened: true })}
            >
              Add destination
            </Button>
          ) : null}
        </Group>

        {destinationsQuery.isError ? (
          <Text c="red" size="sm">
            {destinationsQuery.error instanceof Error
              ? destinationsQuery.error.message
              : "Could not load destinations."}
          </Text>
        ) : destinations.length === 0 && !destinationsQuery.isLoading ? (
          <Text c="dimmed" size="sm">
            No destinations yet. Notifications only appear in the app.
          </Text>
        ) : (
          <Stack gap="sm">
            {destinations.map((destination) => {
              const testResult = testResults[destination.id];
              return (
                <Paper key={destination.id} withBorder radius="md" p="sm">
                  <Group
                    justify="space-between"
                    wrap="nowrap"
                    align="flex-start"
                  >
                    <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                      <Group gap="xs">
                        <Text fw={500}>{destination.name}</Text>
                        <Badge variant="light" color="gray" radius="sm">
                          {destination.scheme}
                        </Badge>
                        <Badge
                          variant="light"
                          radius="sm"
                          color={SEVERITY_COLORS[destination.minSeverity]}
                        >
                          {destination.minSeverity} and above
                        </Badge>
                        {destination.status === "needs_reentry" ? (
                          <Badge color="orange" radius="sm">
                            Re-enter address
                          </Badge>
                        ) : null}
                      </Group>
                      <Code style={{ overflowWrap: "anywhere" }}>
                        {destination.maskedUrl}
                      </Code>
                      <Text size="xs" c="dimmed">
                        At most {destination.maxPerHour} an hour
                        {destination.maxBodyLength != null
                          ? `, ${destination.maxBodyLength} characters each`
                          : ""}
                      </Text>
                      {testResult ? (
                        <Text size="xs" c={testResult.ok ? "teal" : "red"}>
                          {testResult.message}
                        </Text>
                      ) : null}
                    </Stack>
                    {isAdmin ? (
                      <Group gap="xs" wrap="nowrap">
                        <Switch
                          aria-label={`Enable ${destination.name}`}
                          checked={destination.enabled}
                          onChange={(event) =>
                            enableMutation.mutate({
                              id: destination.id,
                              enabled: event.currentTarget.checked,
                            })
                          }
                        />
                        <Tooltip
                          label={
                            deliveryEnabled
                              ? "Send a test notification"
                              : "Outbound delivery is off"
                          }
                        >
                          <ActionIcon
                            variant="light"
                            size="lg"
                            radius="xl"
                            aria-label={`Send a test notification to ${destination.name}`}
                            disabled={
                              !deliveryEnabled ||
                              destination.status === "needs_reentry"
                            }
                            loading={
                              testMutation.isPending &&
                              testMutation.variables === destination.id
                            }
                            onClick={() => testMutation.mutate(destination.id)}
                          >
                            <IconSend size={16} />
                          </ActionIcon>
                        </Tooltip>
                        <ActionIcon
                          variant="light"
                          size="lg"
                          radius="xl"
                          aria-label={`Edit ${destination.name}`}
                          onClick={() =>
                            setModal({ opened: true, destination })
                          }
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
                          onConfirm={() =>
                            deleteMutation.mutateAsync(destination.id)
                          }
                        />
                      </Group>
                    ) : null}
                  </Group>
                </Paper>
              );
            })}
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}
