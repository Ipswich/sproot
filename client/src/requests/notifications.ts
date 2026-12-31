import type {
  ActiveNotifications,
  NotificationAction,
  NotificationActionCreate,
  NotificationActionUpdate,
  NotificationDelivery,
  NotificationDeliveryStatus,
  NotificationDestination,
  NotificationDestinationCreate,
  NotificationDestinationUpdate,
  NotificationMissingPlaceholders,
  NotificationPlaceholder,
  NotificationPreview,
  NotificationPreviewInput,
  NotificationStatus,
} from "@sproot/common/api/v2/Schemas";
import { requestAsync } from "./api";

export async function addNotificationActionAsync(
  automationId: number,
  settings: Omit<NotificationActionCreate, "automationId">,
): Promise<NotificationAction> {
  return requestAsync(
    "POST",
    "/notification-actions",
    "Failed to add the notification action.",
    { automationId, ...settings } satisfies NotificationActionCreate,
  );
}

export async function updateNotificationActionAsync(
  id: number,
  changes: NotificationActionUpdate,
): Promise<NotificationAction> {
  return requestAsync(
    "PATCH",
    `/notification-actions/${id}`,
    "Failed to update the notification action.",
    changes,
  );
}

export async function renderNotificationPreviewAsync(
  request: NotificationPreviewInput,
): Promise<NotificationPreview> {
  return requestAsync(
    "POST",
    "/notification-actions/render",
    "Failed to render the preview.",
    request,
  );
}

export async function getNotificationPlaceholdersAsync(
  automationId: number,
): Promise<NotificationPlaceholder[]> {
  return requestAsync(
    "GET",
    `/notification-actions/placeholders?automationId=${automationId}`,
    "Failed to load placeholders.",
  );
}

/** The placeholders in each of an automation's notification actions that refer to deleted items. */
export async function getMissingNotificationPlaceholdersAsync(
  automationId: number,
): Promise<NotificationMissingPlaceholders[]> {
  return requestAsync(
    "GET",
    `/notification-actions/missing-placeholders?automationId=${automationId}`,
    "Failed to check placeholders.",
  );
}

export async function getNotificationDestinationsAsync(): Promise<
  NotificationDestination[]
> {
  return requestAsync(
    "GET",
    "/notification-destinations",
    "Failed to load notification destinations.",
  );
}

export async function addNotificationDestinationAsync(
  destination: NotificationDestinationCreate,
): Promise<NotificationDestination> {
  return requestAsync(
    "POST",
    "/notification-destinations",
    "Failed to add the destination.",
    destination,
  );
}

export async function updateNotificationDestinationAsync(
  id: number,
  changes: NotificationDestinationUpdate,
): Promise<NotificationDestination> {
  return requestAsync(
    "PATCH",
    `/notification-destinations/${id}`,
    "Failed to update the destination.",
    changes,
  );
}

export async function deleteNotificationDestinationAsync(
  id: number,
): Promise<void> {
  await requestAsync(
    "DELETE",
    `/notification-destinations/${id}`,
    "Failed to delete the destination.",
  );
}

export async function testNotificationDestinationAsync(
  id: number,
): Promise<void> {
  await requestAsync(
    "POST",
    `/notification-destinations/${id}/test`,
    "The test notification could not be sent.",
  );
}

export async function getNotificationStatusAsync(): Promise<NotificationStatus> {
  return requestAsync(
    "GET",
    "/notification-status",
    "Failed to load the notification status.",
  );
}

export async function getNotificationDeliveriesAsync(query: {
  notificationDestinationId?: number;
  status?: NotificationDeliveryStatus;
  limit?: number;
}): Promise<NotificationDelivery[]> {
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      parameters.set(key, String(value));
    }
  }
  return requestAsync(
    "GET",
    `/notification-deliveries?${parameters}`,
    "Failed to load the delivery history.",
  );
}

export async function deleteNotificationActionAsync(id: number): Promise<void> {
  return requestAsync(
    "DELETE",
    `/notification-actions/${id}`,
    "Error deleting notification action",
  );
}

export async function getActiveNotificationsAsync(): Promise<ActiveNotifications> {
  return requestAsync(
    "GET",
    "/notification-actions/active",
    "Failed to load active notifications.",
  );
}
