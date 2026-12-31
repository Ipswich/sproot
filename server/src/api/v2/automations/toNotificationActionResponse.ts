import { NotificationAction } from "@sproot/common/api/v2/Schemas";
import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";

export function toNotificationActionResponse(action: SDBNotificationAction): NotificationAction {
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
