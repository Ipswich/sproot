import {
  NotificationDeliveryKind,
  NotificationDeliveryStatus,
} from "@sproot/common/notifications/NotificationDelivery";
import { NotificationSeverity } from "@sproot/common/notifications/NotificationSeverity";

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
