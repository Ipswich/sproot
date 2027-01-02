import { NotificationAction as NotificationActionResponse } from "@sproot/common/api/v2/Schemas";
import { NotificationAction } from "../../../automation/notifications/NotificationAction";

export function toNotificationActionResponse(
  action: NotificationAction,
): NotificationActionResponse {
  return {
    id: action.id,
    automationId: action.automationId,
    subject: action.subject,
    content: action.content,
    resolveContent: action.resolveContent,
    severity: action.severity,
    notifyOnResolve: action.notifyOnResolve,
    triggerDelaySeconds: action.triggerDelaySeconds,
    resolveDelaySeconds: action.resolveDelaySeconds,
    cooldownSeconds: action.cooldownSeconds,
    renotifySeconds: action.renotifySeconds,
    destinationIds: action.destinationIds,
  };
}
