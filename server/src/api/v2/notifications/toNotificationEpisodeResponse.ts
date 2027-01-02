import { NotificationEpisode as NotificationEpisodeResponse } from "@sproot/common/api/v2/Schemas";
import { NotificationEpisode } from "../../../notifications/NotificationEpisode";
import { toConditionEvaluationsResponse } from "../automations/toConditionEvaluationsResponse";

export function toNotificationEpisodeResponse(
  episode: NotificationEpisode,
): NotificationEpisodeResponse {
  return {
    id: episode.id,
    notificationActionId: episode.notificationActionId,
    triggeredAt: episode.triggeredAt.toISOString(),
    triggerConditions: toConditionEvaluationsResponse(episode.triggerConditions),
    notifiedAt: episode.notifiedAt?.toISOString() ?? null,
    lastNotifiedAt: episode.lastNotifiedAt?.toISOString() ?? null,
    resolvedAt: episode.resolvedAt?.toISOString() ?? null,
    resolveConditions:
      episode.resolveConditions == null
        ? null
        : toConditionEvaluationsResponse(episode.resolveConditions),
    endReason: episode.endReason,
    unknownSince: episode.unknownSince?.toISOString() ?? null,
  };
}
