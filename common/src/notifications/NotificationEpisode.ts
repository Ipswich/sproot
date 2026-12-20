import { IConditionEvaluations } from "../automation/IAutomationEventPayload";

export const NOTIFICATION_EPISODE_END_REASONS = ["resolved", "automation_disabled"] as const;

/** Why an episode ended: its conditions cleared, or its automation stopped being evaluated. */
export type NotificationEpisodeEndReason = (typeof NOTIFICATION_EPISODE_END_REASONS)[number];

/** One stretch of time a notification action was triggered. Times are ISO strings. */
export interface INotificationEpisode {
  id: number;
  notificationActionId: number;
  /** When the conditions first held, before the action's trigger delay. */
  triggeredAt: string;
  triggerConditions: IConditionEvaluations;
  /** When the trigger message was sent, or null while it has not been. */
  notifiedAt: string | null;
  /** When the trigger message or its latest reminder was sent. */
  lastNotifiedAt: string | null;
  /** When the conditions stopped holding, before the action's resolve delay. Null while open. */
  resolvedAt: string | null;
  resolveConditions: IConditionEvaluations | null;
  endReason: NotificationEpisodeEndReason | null;
  /** When the episode's inputs became stale or missing, or null while they are current. */
  unknownSince: string | null;
}
