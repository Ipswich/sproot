import { ActiveNotification, ActiveNotifications } from "@sproot/common/api/v2/Schemas";
import { IActiveNotification } from "../../../automation/notifications/IActiveNotification";
import { IActiveNotificationsResponse } from "../../../automation/notifications/IActiveNotificationResponse";
import { toConditionEvaluationsResponse } from "./toConditionEvaluationsResponse";

function toActiveNotificationResponse(notification: IActiveNotification): ActiveNotification {
  const { payload, episode } = notification;
  return {
    notificationId: notification.notificationId,
    subject: notification.subject,
    content: notification.content,
    payload: {
      automationId: payload.automationId,
      automationName: payload.automationName,
      operator: payload.operator,
      conditions: toConditionEvaluationsResponse(payload.conditions),
    },
    conditionsMet: notification.conditionsMet,
    episode: {
      id: episode.id,
      triggeredAt: episode.triggeredAt,
      unknownSince: episode.unknownSince,
    },
  };
}

export function toActiveNotificationsResponse(
  active: IActiveNotificationsResponse,
): ActiveNotifications {
  return {
    lastRunAt: active.lastRunAt,
    notifications: active.notifications.map(toActiveNotificationResponse),
  };
}
