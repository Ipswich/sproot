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
  /** The destinations the action sends to, in ascending order. Empty for in-app only. */
  destinationIds: number[];
};

export type { SDBNotificationAction };
