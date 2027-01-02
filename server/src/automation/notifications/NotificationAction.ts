import { NotificationSeverity } from "@sproot/common/notifications/NotificationSeverity";

export type NotificationAction = {
  id: number;
  automationId: number;
  subject: string;
  content: string;
  /** The template for resolve messages, or null for the default. */
  resolveContent: string | null;
  severity: NotificationSeverity;
  notifyOnResolve: boolean;
  triggerDelaySeconds: number;
  resolveDelaySeconds: number;
  cooldownSeconds: number;
  renotifySeconds: number | null;
  /** The destinations the action sends to, in ascending order. Empty for in-app only. */
  destinationIds: number[];
};
