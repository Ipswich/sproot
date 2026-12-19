import { IAutomationEventPayload } from "./IAutomationEventPayload";

export interface IActiveNotification {
  notificationId: number;
  subject: string;
  content: string;
  payload: IAutomationEventPayload;
  /** The action's open episode, or null when its trigger delay has not yet passed. */
  episode: { id: number; triggeredAt: string; unknownSince: string | null } | null;
}
