import { NotificationSeverity } from "./NotificationSeverity";

export const NOTIFICATION_DELIVERY_KINDS = [
  "triggered",
  "resolved",
  "renotify",
  "data_unavailable",
  "data_restored",
  "rate_limited",
] as const;

export type NotificationDeliveryKind = (typeof NOTIFICATION_DELIVERY_KINDS)[number];

export const NOTIFICATION_DELIVERY_STATUSES = [
  "pending",
  "sending",
  "sent",
  "failed",
  "expired",
  "superseded",
  "suppressed",
  "cancelled",
] as const;

/**
 * pending: waiting to be sent or retried. sending: being handed to Apprise. superseded: replaced by a
 * newer message, or made pointless by an earlier one, before it was sent. suppressed: the
 * destination's hourly cap was reached. cancelled: its destination was disabled or deleted before it
 * was sent.
 */
export type NotificationDeliveryStatus = (typeof NOTIFICATION_DELIVERY_STATUSES)[number];

export function isNotificationDeliveryStatus(value: unknown): value is NotificationDeliveryStatus {
  return (NOTIFICATION_DELIVERY_STATUSES as readonly unknown[]).includes(value);
}

/** One message to one destination. Times are ISO strings. */
export interface INotificationDelivery {
  id: number;
  notificationDestinationId: number;
  notificationActionId: number | null;
  notificationEpisodeId: number | null;
  kind: NotificationDeliveryKind;
  title: string;
  body: string;
  severity: NotificationSeverity;
  status: NotificationDeliveryStatus;
  attempts: number;
  nextAttemptAt: string;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
}
