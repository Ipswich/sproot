import { NotificationDelivery as NotificationDeliveryResponse } from "@sproot/common/api/v2/Schemas";
import { NotificationDelivery } from "../../../notifications/NotificationDelivery";

export function toNotificationDeliveryResponse(
  delivery: NotificationDelivery,
): NotificationDeliveryResponse {
  return {
    id: delivery.id,
    notificationDestinationId: delivery.notificationDestinationId,
    notificationActionId: delivery.notificationActionId,
    notificationEpisodeId: delivery.notificationEpisodeId,
    kind: delivery.kind,
    title: delivery.title,
    body: delivery.body,
    severity: delivery.severity,
    status: delivery.status,
    attempts: delivery.attempts,
    nextAttemptAt: delivery.nextAttemptAt.toISOString(),
    lastError: delivery.lastError,
    createdAt: delivery.createdAt.toISOString(),
    sentAt: delivery.sentAt?.toISOString() ?? null,
  };
}
