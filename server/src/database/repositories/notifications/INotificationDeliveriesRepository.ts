import { SDBNotificationDelivery } from "@sproot/common/database/SDBNotificationDelivery";
import { NotificationDeliveryStatus } from "@sproot/common/notifications/NotificationDelivery";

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
  /** Marks the pending messages for one action and destination superseded, and returns them. */
  supersedePendingAsync(
    notificationActionId: number,
    notificationDestinationId: number,
  ): Promise<SDBNotificationDelivery[]>;
  /** Messages to a destination created since `since` that count toward its hourly cap. */
  countTowardCapAsync(notificationDestinationId: number, since: Date): Promise<number>;
  hasRateLimitNoticeSinceAsync(notificationDestinationId: number, since: Date): Promise<boolean>;
  /** Pending messages due at `now`, oldest first. */
  getDueAsync(now: Date, limit: number): Promise<SDBNotificationDelivery[]>;
  markSentAsync(id: number, sentAt: Date, attempts: number): Promise<void>;
  markRetryAsync(id: number, attempts: number, nextAttemptAt: Date, error: string): Promise<void>;
  markFailedAsync(id: number, attempts: number, error: string): Promise<void>;
  /** Marks pending messages created before `createdBefore` expired. Returns the expired rows. */
  expirePendingAsync(createdBefore: Date): Promise<SDBNotificationDelivery[]>;
  /** Failed and expired messages since `since`, by destination. */
  getFailureSummaryAsync(since: Date): Promise<NotificationDeliveryFailureSummary[]>;
  /** Deletes messages that are no longer pending and were created more than `retention` ago, a Postgres interval. */
  purgeAsync(retention: string): Promise<number>;
}
