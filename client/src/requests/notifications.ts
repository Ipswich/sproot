import { IActiveNotificationsResponse } from "@sproot/common/automation/IActiveNotificationResponse";
import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";
import type {
  INotificationDeliveryStatus,
  INotificationDestination,
} from "@sproot/common/notifications/INotificationDestination";
import type {
  INotificationDelivery,
  NotificationDeliveryStatus,
} from "@sproot/common/notifications/NotificationDelivery";
import type { INotificationPlaceholder } from "@sproot/common/notifications/NotificationPlaceholder";
import type { NotificationSeverity } from "@sproot/common/notifications/NotificationSeverity";
import { requestAsync } from "./api";

export type NotificationActionSettings = Omit<
  SDBNotificationAction,
  "id" | "automationId"
>;

export async function addNotificationActionAsync(
  automationId: number,
  settings: Partial<NotificationActionSettings> &
    Pick<NotificationActionSettings, "subject" | "content">,
): Promise<SDBNotificationAction> {
  return requestAsync(
    "POST",
    "/notification-actions",
    "Failed to add the notification action.",
    { automationId, ...settings },
  );
}

export async function updateNotificationActionAsync(
  id: number,
  changes: Partial<NotificationActionSettings>,
): Promise<SDBNotificationAction> {
  return requestAsync(
    "PATCH",
    `/notification-actions/${id}`,
    "Failed to update the notification action.",
    changes,
  );
}

export type NotificationPreviewKind =
  "triggered" | "renotify" | "resolved" | "data_unavailable" | "data_restored";

export async function renderNotificationPreviewAsync(request: {
  automationId: number;
  notificationActionId?: number;
  subject: string;
  content: string;
  resolveContent: string | null;
  kind: NotificationPreviewKind;
}): Promise<{ title: string; body: string; missingPlaceholders: string[] }> {
  return requestAsync(
    "POST",
    "/notification-actions/render",
    "Failed to render the preview.",
    request,
  );
}

export async function getNotificationPlaceholdersAsync(
  automationId: number,
): Promise<INotificationPlaceholder[]> {
  return requestAsync(
    "GET",
    `/notification-actions/placeholders?automationId=${automationId}`,
    "Failed to load placeholders.",
  );
}

/** The placeholders in each of an automation's notification actions that refer to deleted items. */
export async function getMissingNotificationPlaceholdersAsync(
  automationId: number,
): Promise<{ notificationActionId: number; missingPlaceholders: string[] }[]> {
  return requestAsync(
    "GET",
    `/notification-actions/missing-placeholders?automationId=${automationId}`,
    "Failed to check placeholders.",
  );
}

export type NewNotificationDestination = {
  name: string;
  appriseUrl: string;
  minSeverity: NotificationSeverity;
  maxPerHour: number;
  maxBodyLength: number | null;
  enabled: boolean;
};

export async function getNotificationDestinationsAsync(): Promise<
  INotificationDestination[]
> {
  return requestAsync(
    "GET",
    "/notification-destinations",
    "Failed to load notification destinations.",
  );
}

export async function addNotificationDestinationAsync(
  destination: NewNotificationDestination,
): Promise<INotificationDestination> {
  return requestAsync(
    "POST",
    "/notification-destinations",
    "Failed to add the destination.",
    destination,
  );
}

export async function updateNotificationDestinationAsync(
  id: number,
  changes: Partial<NewNotificationDestination>,
): Promise<INotificationDestination> {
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

export async function getNotificationStatusAsync(): Promise<INotificationDeliveryStatus> {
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
}): Promise<INotificationDelivery[]> {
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

export async function getActiveNotificationsAsync(): Promise<IActiveNotificationsResponse> {
  return requestAsync(
    "GET",
    "/notification-actions/active",
    "Failed to load active notifications.",
  );
}
