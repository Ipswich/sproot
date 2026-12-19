import { NotificationSeverity } from "./NotificationSeverity";

type NotificationDestinationStatus = "ok" | "needs_reentry";

/** A notification destination as the API returns it, without its Apprise URL. */
interface INotificationDestination {
  id: number;
  name: string;
  scheme: string;
  maskedUrl: string;
  minSeverity: NotificationSeverity;
  maxPerHour: number;
  maxBodyLength: number | null;
  enabled: boolean;
  status: NotificationDestinationStatus;
}

interface INotificationDeliveryStatus {
  /** Whether an Apprise server is configured. */
  enabled: boolean;
  /** Whether the Apprise server answered its status check, or null when none is configured. */
  reachable: boolean | null;
  /** Destinations with messages that failed or expired in the last 24 hours. */
  recentFailures: {
    notificationDestinationId: number;
    name: string;
    count: number;
    /** ISO time of the newest such message. */
    lastFailedAt: string;
  }[];
}

export type {
  INotificationDestination,
  INotificationDeliveryStatus,
  NotificationDestinationStatus,
};
