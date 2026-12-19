export const NOTIFICATION_PLACEHOLDER_GROUPS = [
  "message",
  "episode",
  "conditions",
  "trigger",
  "sensors",
  "outputs",
] as const;

/**
 * message: about the automation and event. episode: episode times. conditions: the automation's
 * conditions now. trigger: its conditions when the episode began. sensors and outputs: current values.
 */
export type NotificationPlaceholderGroup = (typeof NOTIFICATION_PLACEHOLDER_GROUPS)[number];

/** One placeholder a notification template can use, with a label for pickers. */
export interface INotificationPlaceholder {
  placeholder: string;
  label: string;
  group: NotificationPlaceholderGroup;
  description: string;
}
