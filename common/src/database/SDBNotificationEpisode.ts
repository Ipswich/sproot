import { IConditionEvaluations } from "../automation/IAutomationEventPayload";
import { NotificationEpisodeEndReason } from "../notifications/NotificationEpisode";

type SDBNotificationEpisode = {
  id: number;
  notificationActionId: number;
  triggeredAt: Date;
  triggerConditions: IConditionEvaluations;
  notifiedAt: Date | null;
  lastNotifiedAt: Date | null;
  resolvedAt: Date | null;
  resolveConditions: IConditionEvaluations | null;
  endReason: NotificationEpisodeEndReason | null;
  unknownSince: Date | null;
};

export type { SDBNotificationEpisode };
