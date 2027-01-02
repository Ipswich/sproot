import { NotificationDestination as NotificationDestinationResponse } from "@sproot/common/api/v2/Schemas";
import { NotificationDestination } from "../../../notifications/NotificationDestination";
import { maskAppriseUrl } from "@sproot/common/notifications/AppriseUrl";

/** Leaves out the Apprise URL, which carries credentials. */
export function toNotificationDestinationResponse(
  destination: NotificationDestination,
): NotificationDestinationResponse {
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
