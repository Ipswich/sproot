import { NotificationDeliveryStatus } from "@sproot/common/notifications/NotificationDelivery";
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

export type NotificationDelivery = {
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
  nextAttemptAt: Date;
  lastError: string | null;
  createdAt: Date;
  sentAt: Date | null;
};
