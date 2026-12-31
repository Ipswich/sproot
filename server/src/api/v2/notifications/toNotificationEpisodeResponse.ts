import { NotificationEpisode } from "@sproot/common/api/v2/Schemas";
import { SDBNotificationEpisode } from "@sproot/common/database/SDBNotificationEpisode";
import { toConditionEvaluationsResponse } from "../automations/toConditionEvaluationsResponse";

export function toNotificationEpisodeResponse(
  episode: SDBNotificationEpisode,
): NotificationEpisode {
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
