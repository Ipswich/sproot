import {
  ActionIcon,
  Badge,
  Group,
  LoadingOverlay,
  Paper,
  Stack,
  Text,
} from "@mantine/core";
import { IconPencil } from "@tabler/icons-react";
import { SDBNotificationAction } from "@sproot/database/SDBNotificationAction";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import ConfirmDeleteButton from "../../../components/ConfirmDeleteButton";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import { getNotificationActionsByAutomationIdAsync } from "../../../requests/automations";
import {
  deleteNotificationActionAsync,
  getMissingNotificationPlaceholdersAsync,
  getNotificationDestinationsAsync,
} from "../../../requests/notifications";
import { SEVERITY_COLORS } from "../../settings/notifications/severity";
import NotificationActionForm from "./NotificationActionForm";
import { MissingPlaceholdersBadge } from "./MissingPlaceholders";

export interface NotificationActionsTableProps {
  automationId: number;
  readOnly?: boolean;
}

export default function NotificationActionsTable({
  automationId,
  readOnly = false,
}: NotificationActionsTableProps) {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<number | null>(null);

  const notificationActionsQuery = useQuery({
    queryKey: ["notificationActions", automationId],
    queryFn: () => getNotificationActionsByAutomationIdAsync(automationId),
  });
  const destinationsQuery = useQuery({
    queryKey: ["notificationDestinations"],
    queryFn: () => getNotificationDestinationsAsync(),
  });
  const missingPlaceholdersQuery = useQuery({
    queryKey: ["notificationActions", automationId, "missingPlaceholders"],
    queryFn: () => getMissingNotificationPlaceholdersAsync(automationId),
    retry: false,
  });

  const deleteNotificationActionMutation = useMutation({
    mutationFn: async (notificationActionId: number) => {
      await deleteNotificationActionAsync(notificationActionId);
    },
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: ["notificationActions", automationId],
      });
    },
  });

  const destinationNames = new Map(
    (destinationsQuery.data ?? []).map((destination) => [
      destination.id,
      destination.name,
    ]),
  );
  const actions = notificationActionsQuery.data ?? [];
  const missingPlaceholders = new Map(
    (missingPlaceholdersQuery.data ?? []).map((entry) => [
      entry.notificationActionId,
      entry.missingPlaceholders,
    ]),
  );

  if (notificationActionsQuery.isLoading) {
    return (
      <LoadingOverlay
        style={{ height: "100%", pointerEvents: "none" }}
        visible
        zIndex={90}
        overlayProps={{
          backgroundOpacity: 0.92,
          color: "var(--mantine-color-body)",
        }}
        loaderProps={{ color: "teal", type: "bars", size: "lg" }}
      />
    );
  }

  if (actions.length === 0) {
    return <Text c="dimmed">None</Text>;
  }

  return (
    <Stack gap="sm">
      <RequestErrorAlert
        title="Unable to delete action"
        error={deleteNotificationActionMutation.error}
      />
      {actions.map((action) => (
        <Paper key={action.id} withBorder radius="md" p="sm">
          {editingId === action.id ? (
            <NotificationActionForm
              automationId={automationId}
              action={action}
              onSaved={() => setEditingId(null)}
              onCancel={() => setEditingId(null)}
            />
          ) : (
            <Group align="center" justify="space-between" wrap="nowrap">
              <div style={{ flex: 1, minWidth: 0 }}>
                <NotificationActionRow
                  action={action}
                  destinationNames={destinationNames}
                  missingPlaceholders={missingPlaceholders.get(action.id) ?? []}
                />
              </div>
              {readOnly ? null : (
                <Group gap="xs" wrap="nowrap">
                  <ActionIcon
                    variant="light"
                    size="lg"
                    radius="xl"
                    aria-label={`Edit ${action.subject}`}
                    onClick={() => setEditingId(action.id)}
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
                      deleteNotificationActionMutation.mutate(action.id)
                    }
                  />
                </Group>
              )}
            </Group>
          )}
        </Paper>
      ))}
    </Stack>
  );
}

function NotificationActionRow({
  action,
  destinationNames,
  missingPlaceholders,
}: {
  action: SDBNotificationAction;
  destinationNames: Map<number, string>;
  missingPlaceholders: string[];
}) {
  const destinations = action.destinationIds.map(
    (id) => destinationNames.get(id) ?? `Destination ${id}`,
  );
  return (
    <Stack gap={2} align="flex-start">
      <Group gap={6}>
        <Badge variant="light" color="grape" radius="sm">
          Notification
        </Badge>
        <Badge
          variant="light"
          color={SEVERITY_COLORS[action.severity]}
          radius="sm"
        >
          {action.severity}
        </Badge>
        {missingPlaceholders.length > 0 ? (
          <MissingPlaceholdersBadge placeholders={missingPlaceholders} />
        ) : null}
      </Group>
      <Text fw={500}>{action.subject}</Text>
      <Text size="sm" c="dimmed" lineClamp={2} ta="left">
        {action.content}
      </Text>
      <Text size="xs" c="dimmed" ta="left">
        {destinations.length === 0 ? (
          "In the app only"
        ) : (
          <Fragment>In the app and to {destinations.join(", ")}</Fragment>
        )}
      </Text>
    </Stack>
  );
}
