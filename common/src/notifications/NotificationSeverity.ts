/** Matches the message types Apprise accepts. */
const NOTIFICATION_SEVERITY_VALUES = ["info", "success", "warning", "failure"] as const;

type NotificationSeverity = (typeof NOTIFICATION_SEVERITY_VALUES)[number];

function isNotificationSeverity(value: unknown): value is NotificationSeverity {
  return NOTIFICATION_SEVERITY_VALUES.includes(value as NotificationSeverity);
}

export { NOTIFICATION_SEVERITY_VALUES, isNotificationSeverity };
export type { NotificationSeverity };
