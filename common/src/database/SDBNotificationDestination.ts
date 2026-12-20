import { NotificationSeverity } from "../notifications/NotificationSeverity";

type SDBNotificationDestination = {
  id: number;
  name: string;
  /** The Apprise URL, or null when the stored value cannot be decrypted with the current secret. */
  appriseUrl: string | null;
  scheme: string;
  minSeverity: NotificationSeverity;
  maxPerHour: number;
  maxBodyLength: number | null;
  enabled: boolean;
};

export type { SDBNotificationDestination };
