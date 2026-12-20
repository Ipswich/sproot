import { IConditionEvaluations } from "@sproot/common/automation/IAutomationEventPayload";
import { SDBNotificationEpisode } from "@sproot/common/database/SDBNotificationEpisode";
import { NotificationEpisodeEndReason } from "@sproot/common/notifications/NotificationEpisode";

export type NotificationEpisodeChanges = Partial<
  Pick<SDBNotificationEpisode, "notifiedAt" | "lastNotifiedAt" | "unknownSince">
>;

export type NotificationEpisodeQuery = {
  notificationActionId?: number;
  /** True for open episodes only, false for closed ones only. */
  open?: boolean;
  limit: number;
};

export interface INotificationEpisodesRepository {
  /** Newest first. */
  getAsync(query: NotificationEpisodeQuery): Promise<SDBNotificationEpisode[]>;
  getOpenAsync(): Promise<SDBNotificationEpisode[]>;
  /** When each action last sent a trigger message, across all its episodes. */
  getLastNotifiedAtAsync(): Promise<Map<number, Date>>;
  openAsync(
    notificationActionId: number,
    triggeredAt: Date,
    triggerConditions: IConditionEvaluations,
    notifiedAt: Date | null,
  ): Promise<number>;
  updateAsync(id: number, changes: NotificationEpisodeChanges): Promise<void>;
  closeAsync(
    id: number,
    resolvedAt: Date,
    resolveConditions: IConditionEvaluations | null,
    endReason: NotificationEpisodeEndReason,
  ): Promise<void>;
  /** Deletes closed episodes that resolved more than `retention` ago, a Postgres interval such as "90 days". */
  purgeClosedAsync(retention: string): Promise<number>;
}
