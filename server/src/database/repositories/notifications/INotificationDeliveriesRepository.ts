import { SDBNotificationDelivery } from "@sproot/common/database/SDBNotificationDelivery";
import {
  NotificationDeliveryKind,
  NotificationDeliveryStatus,
} from "@sproot/common/notifications/NotificationDelivery";

export type NewNotificationDelivery = Omit<
  SDBNotificationDelivery,
  "id" | "attempts" | "lastError" | "sentAt"
>;

export type NotificationDeliveryQuery = {
  notificationDestinationId?: number;
  status?: NotificationDeliveryStatus;
  limit: number;
};

export type NotificationDeliveryFailureSummary = {
  notificationDestinationId: number;
  count: number;
  lastFailedAt: Date;
};

export interface INotificationDeliveriesRepository {
  /** Newest first. */
  getAsync(query: NotificationDeliveryQuery): Promise<SDBNotificationDelivery[]>;
  addAsync(delivery: NewNotificationDelivery): Promise<number>;
  /**
   * Marks the pending messages of `kinds` for one action and destination superseded, and returns
   * them. With `notificationEpisodeId`, only those of that episode (null: of no episode).
   */
  supersedePendingAsync(
    notificationActionId: number,
    notificationDestinationId: number,
    kinds: NotificationDeliveryKind[],
    notificationEpisodeId?: number | null,
  ): Promise<SDBNotificationDelivery[]>;
  /** Whether a message of `kind` for one action, destination and episode has one of `statuses`. */
  hasDeliveryAsync(
    notificationActionId: number,
    notificationDestinationId: number,
    kind: NotificationDeliveryKind,
    notificationEpisodeId: number | null,
    statuses: NotificationDeliveryStatus[],
  ): Promise<boolean>;
  /** Messages to a destination created since `since` that count toward its hourly cap. */
  countTowardCapAsync(notificationDestinationId: number, since: Date): Promise<number>;
  hasRateLimitNoticeSinceAsync(notificationDestinationId: number, since: Date): Promise<boolean>;
  /**
   * Marks pending messages due at `now` as sending and returns them, oldest first. Rows another
   * caller is claiming are skipped.
   */
  claimDueAsync(now: Date, limit: number): Promise<SDBNotificationDelivery[]>;
  /** Returns messages left sending, as by a restart mid-send, to pending. Returns how many. */
  requeueSendingAsync(): Promise<number>;
  /** The mark methods change only a message that is sending. */
  markSentAsync(id: number, sentAt: Date, attempts: number): Promise<void>;
  /** Returns the message to pending, due at `nextAttemptAt`. */
  markRetryAsync(id: number, attempts: number, nextAttemptAt: Date, error: string): Promise<void>;
  markFailedAsync(id: number, attempts: number, error: string): Promise<void>;
  markCancelledAsync(id: number, reason: string): Promise<void>;
  /** Marks pending messages created before `createdBefore` expired. Returns the expired rows. */
  expirePendingAsync(createdBefore: Date): Promise<SDBNotificationDelivery[]>;
  /** Failed and expired messages since `since`, by destination. */
  getFailureSummaryAsync(since: Date): Promise<NotificationDeliveryFailureSummary[]>;
  /**
   * Deletes messages that are neither pending nor sending and were created more than `retention`
   * ago, a Postgres interval. Messages of an episode still open are kept, since its resolve checks
   * whether its trigger was sent.
   */
  purgeAsync(retention: string): Promise<number>;
}
