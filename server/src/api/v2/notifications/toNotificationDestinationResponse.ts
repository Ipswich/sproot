import { NotificationDestination } from "@sproot/common/api/v2/Schemas";
import { SDBNotificationDestination } from "@sproot/common/database/SDBNotificationDestination";
import { maskAppriseUrl } from "@sproot/common/notifications/AppriseUrl";

/** Leaves out the Apprise URL, which carries credentials. */
export function toNotificationDestinationResponse(
  destination: SDBNotificationDestination,
): NotificationDestination {
  return {
    id: destination.id,
    name: destination.name,
    scheme: destination.scheme,
    maskedUrl: maskAppriseUrl(destination.scheme),
    minSeverity: destination.minSeverity,
    maxPerHour: destination.maxPerHour,
    maxBodyLength: destination.maxBodyLength,
    enabled: destination.enabled,
    status: destination.appriseUrl == null ? "needs_reentry" : "ok",
  };
}
