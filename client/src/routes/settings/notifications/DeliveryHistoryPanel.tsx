import { useState } from "react";
import {
  Badge,
  Box,
  Group,
  Paper,
  ScrollArea,
  Select,
  Stack,
  Table,
  Text,
  Tooltip,
} from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import type {
  NotificationDeliveryKind,
  NotificationDeliveryStatus,
} from "@sproot/common/api/v2/Schemas";
import { NOTIFICATION_DELIVERY_STATUSES } from "@sproot/common/notifications/NotificationDelivery";
import {
  getNotificationDeliveriesAsync,
  getNotificationDestinationsAsync,
} from "../../../requests/notifications";
import { formatDateForDisplay } from "@sproot/common/utility/DisplayFormats";

const STATUS_COLORS: Record<NotificationDeliveryStatus, string> = {
  pending: "blue",
  sending: "cyan",
  sent: "teal",
  failed: "red",
  expired: "orange",
  superseded: "gray",
  suppressed: "yellow",
  cancelled: "gray",
};

const STATUS_DESCRIPTIONS: Record<NotificationDeliveryStatus, string> = {
  pending: "Waiting to be sent, or to be tried again.",
  sending: "Being handed to Apprise.",
  sent: "Apprise accepted it.",
  failed: "It could not be delivered.",
  expired: "It waited too long to be worth sending.",
  superseded:
    "A newer message for the same notification replaced it before it was sent, or it was a resolve whose trigger never reached this destination.",
  suppressed: "The destination's hourly limit was reached.",
  cancelled: "Its destination was turned off or deleted before it was sent.",
};

const KIND_LABELS: Record<NotificationDeliveryKind, string> = {
  triggered: "Triggered",
  renotify: "Reminder",
  resolved: "Resolved",
  data_unavailable: "Data unavailable",
  data_restored: "Data restored",
  rate_limited: "Limit notice",
};

export default function DeliveryHistoryPanel() {
  const [destinationId, setDestinationId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const destinationsQuery = useQuery({
    queryKey: ["notificationDestinations"],
    queryFn: () => getNotificationDestinationsAsync(),
  });
  const deliveriesQuery = useQuery({
    queryKey: ["notificationDeliveries", destinationId, status],
    queryFn: () =>
      getNotificationDeliveriesAsync({
        ...(destinationId == null
          ? {}
          : { notificationDestinationId: Number(destinationId) }),
        ...(status == null
          ? {}
          : { status: status as NotificationDeliveryStatus }),
        limit: 100,
      }),
    refetchInterval: 15000,
  });

  const names = new Map(
    (destinationsQuery.data ?? []).map((destination) => [
      destination.id,
      destination.name,
    ]),
  );
  const deliveries = deliveriesQuery.data ?? [];

  return (
    <Paper withBorder shadow="xs" radius="lg" p="lg">
      <Stack gap="md">
        <Group justify="space-between" align="flex-end" wrap="wrap">
          <Box>
            <Text fw={600}>Delivery history</Text>
            <Text size="sm" c="dimmed">
              Messages from the last 30 days, newest first.
            </Text>
          </Box>
          <Group gap="sm">
            <Select
              placeholder="All destinations"
              clearable
              data={(destinationsQuery.data ?? []).map((destination) => ({
                value: String(destination.id),
                label: destination.name,
              }))}
              value={destinationId}
              onChange={setDestinationId}
            />
            <Select
              placeholder="Any status"
              clearable
              data={NOTIFICATION_DELIVERY_STATUSES.map((value) => ({
                value,
                label: value,
              }))}
              value={status}
              onChange={setStatus}
            />
          </Group>
        </Group>

        {deliveriesQuery.isError ? (
          <Text c="red" size="sm">
            {deliveriesQuery.error instanceof Error
              ? deliveriesQuery.error.message
              : "Could not load the delivery history."}
          </Text>
        ) : deliveries.length === 0 ? (
          <Text c="dimmed" size="sm">
            {deliveriesQuery.isLoading ? "Loading…" : "Nothing here yet."}
          </Text>
        ) : (
          <ScrollArea.Autosize mah={480} type="auto">
            <Table striped highlightOnHover verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>When</Table.Th>
                  <Table.Th>Destination</Table.Th>
                  <Table.Th>Message</Table.Th>
                  <Table.Th>Status</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {deliveries.map((delivery) => (
                  <Table.Tr key={delivery.id}>
                    <Table.Td style={{ whiteSpace: "nowrap" }}>
                      {formatDateForDisplay(delivery.createdAt)}
                    </Table.Td>
                    <Table.Td>
                      {names.get(delivery.notificationDestinationId) ??
                        `Destination ${delivery.notificationDestinationId}`}
                    </Table.Td>
                    <Table.Td>
                      <Text size="xs" c="dimmed">
                        {KIND_LABELS[delivery.kind]}
                      </Text>
                      <Text size="sm" fw={500} lineClamp={1}>
                        {delivery.title}
                      </Text>
                      <Text
                        size="xs"
                        c="dimmed"
                        lineClamp={2}
                        style={{ whiteSpace: "pre-line" }}
                      >
                        {delivery.body}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Tooltip
                        multiline
                        w={260}
                        label={
                          delivery.lastError
                            ? `${STATUS_DESCRIPTIONS[delivery.status]} ${delivery.lastError}`
                            : STATUS_DESCRIPTIONS[delivery.status]
                        }
                      >
                        <Badge
                          variant="light"
                          color={STATUS_COLORS[delivery.status]}
                        >
                          {delivery.status}
                        </Badge>
                      </Tooltip>
                      {delivery.attempts > 1 ? (
                        <Text size="xs" c="dimmed">
                          {delivery.attempts} attempts
                        </Text>
                      ) : null}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </ScrollArea.Autosize>
        )}
      </Stack>
    </Paper>
  );
}
