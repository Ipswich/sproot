import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";
import { IAutomationEventPayload } from "@sproot/common/automation/IAutomationEventPayload";
import type { ISprootTransaction } from "../../database/ISprootDB";
import { NotificationMessageKind } from "./NotificationStateMachine";

export interface NotificationMessage {
  kind: NotificationMessageKind;
  action: SDBNotificationAction;
  episodeId: number | null;
  automation: IAutomationEventPayload;
  occurredAt: Date;
}

/** Receives the messages notification actions decide to send, inside the transaction that records the change behind them. */
export interface INotificationSink {
  enqueueAsync(transaction: ISprootTransaction, message: NotificationMessage): Promise<void>;
}
