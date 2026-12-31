export const NOTIFICATION_EPISODE_END_REASONS = ["resolved", "automation_disabled"] as const;

/** Why an episode ended: its conditions cleared, or its automation stopped being evaluated. */
export type NotificationEpisodeEndReason = (typeof NOTIFICATION_EPISODE_END_REASONS)[number];
