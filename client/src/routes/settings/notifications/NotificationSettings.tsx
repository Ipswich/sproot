import { useHasRole } from "@sproot/sproot-client/src/session/useSession";
import { Alert, Stack, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { getNotificationStatusAsync } from "../../../requests/notifications";
import { formatDateForDisplay } from "@sproot/common/utility/DisplayFormats";
import DestinationsPanel from "./DestinationsPanel";
import DeliveryHistoryPanel from "./DeliveryHistoryPanel";
import NotificationPreferencesPanel from "./NotificationPreferencesPanel";

export default function NotificationSettings() {
  const isAdmin = useHasRole("admin");
  const statusQuery = useQuery({
    queryKey: ["notificationStatus"],
    queryFn: () => getNotificationStatusAsync(),
    refetchInterval: 30000,
  });
  const status = statusQuery.data;

  return (
    <Stack gap="lg">
      {status != null && !status.enabled ? (
        <Alert color="gray" variant="light" title="Outbound delivery is off">
          <Text size="sm">
            Notifications only appear in the app. To send them to destinations,
            start the Apprise service and set APPRISE_URL for the Sproot server;
            the documentation explains how.
          </Text>
        </Alert>
      ) : null}
      {status?.enabled && status.reachable === false ? (
        <Alert color="red" variant="light" title="Apprise is not answering">
          <Text size="sm">
            Messages are queued and retried, but none can be sent until the
            Apprise service is reachable at APPRISE_URL.
          </Text>
        </Alert>
      ) : null}
      {status != null && status.recentFailures.length > 0 ? (
        <Alert
          color="orange"
          variant="light"
          title="Some messages were not delivered"
        >
          <Stack gap={2}>
            {status.recentFailures.map((failure) => (
              <Text size="sm" key={failure.notificationDestinationId}>
                {failure.name ||
                  `Destination ${failure.notificationDestinationId}`}
                : {failure.count} in the last 24 hours, most recently{" "}
                {formatDateForDisplay(failure.lastFailedAt)}. The delivery
                history below shows why.
              </Text>
            ))}
          </Stack>
        </Alert>
      ) : null}
      <DestinationsPanel deliveryEnabled={status?.enabled ?? false} />
      {isAdmin ? <NotificationPreferencesPanel /> : null}
      <DeliveryHistoryPanel />
    </Stack>
  );
}
