import { NotificationSeverity } from "../notifications/NotificationSeverity";

type SDBNotificationAction = {
  id: number;
  automationId: number;
  subject: string;
  content: string;
  severity: NotificationSeverity;
  notifyOnResolve: boolean;
  triggerDelaySeconds: number;
  resolveDelaySeconds: number;
  cooldownSeconds: number;
  renotifySeconds: number | null;
};

export type { SDBNotificationAction };
