import { IConditionEvaluations } from "../automation/IAutomationEventPayload";
import { NotificationEpisodeEndReason } from "../notifications/NotificationEpisode";

type SDBNotificationEpisode = {
  id: number;
  notificationActionId: number;
  /** When the conditions first held, before the action's trigger delay. */
  triggeredAt: Date;
  triggerConditions: IConditionEvaluations;
  /** When the trigger message was sent, or null while it has not been. */
  notifiedAt: Date | null;
  /** When the trigger message or its latest reminder was sent. */
  lastNotifiedAt: Date | null;
  /** When the conditions stopped holding, before the action's resolve delay. Null while open. */
  resolvedAt: Date | null;
  resolveConditions: IConditionEvaluations | null;
  endReason: NotificationEpisodeEndReason | null;
  /** When the episode's inputs became stale or missing, or null while they are current. */
  unknownSince: Date | null;
};

export type { SDBNotificationEpisode };
