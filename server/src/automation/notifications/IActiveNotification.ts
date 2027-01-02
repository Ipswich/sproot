import { IAutomationEventPayload } from "../IAutomationEventPayload";

export interface IActiveNotification {
  notificationId: number;
  /** The subject, rendered with the current readings. */
  subject: string;
  /** The message, rendered with the current readings. */
  content: string;
  /** The automation's latest evaluation. */
  payload: IAutomationEventPayload;
  /**
   * Whether the automation's conditions were met at its latest evaluation, or null while its data
   * is unavailable. False while the notification waits out its resolve delay.
   */
  conditionsMet: boolean | null;
  episode: { id: number; triggeredAt: string; unknownSince: string | null };
}
