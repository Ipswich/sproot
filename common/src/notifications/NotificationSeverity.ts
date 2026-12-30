/** Matches the message types Apprise accepts. */
const NOTIFICATION_SEVERITY_VALUES = ["info", "success", "warning", "failure"] as const;

type NotificationSeverity = (typeof NOTIFICATION_SEVERITY_VALUES)[number];

function isNotificationSeverity(value: unknown): value is NotificationSeverity {
  return NOTIFICATION_SEVERITY_VALUES.includes(value as NotificationSeverity);
}

/**
 * Whether a message of `severity` reaches a destination whose minimum is `minimum`, in the order
 * info, success, warning, failure.
 */
function meetsMinimumSeverity(
  severity: NotificationSeverity,
  minimum: NotificationSeverity,
): boolean {
  return (
    NOTIFICATION_SEVERITY_VALUES.indexOf(severity) >= NOTIFICATION_SEVERITY_VALUES.indexOf(minimum)
  );
}

export { NOTIFICATION_SEVERITY_VALUES, isNotificationSeverity, meetsMinimumSeverity };
export type { NotificationSeverity };
