import {
  NotificationDeliveryKind,
  NotificationDeliveryStatus,
} from "../notifications/NotificationDelivery";
import { NotificationSeverity } from "../notifications/NotificationSeverity";

type SDBNotificationDelivery = {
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

export type { SDBNotificationDelivery };
