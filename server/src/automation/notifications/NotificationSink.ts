import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";
import { IAutomationEventPayload } from "@sproot/common/automation/IAutomationEventPayload";
import type { ISprootTransaction } from "../../database/ISprootDB";
import { IConditionEvaluations } from "@sproot/common/automation/IAutomationEventPayload";
import { NotificationMessageKind } from "./NotificationStateMachine";

export interface NotificationMessage {
  kind: NotificationMessageKind;
  action: SDBNotificationAction;
  episodeId: number | null;
  /** The episode the message belongs to, with its resolve time and conditions once it has ended. */
  episode: {
    triggeredAt: Date;
    triggerConditions: IConditionEvaluations;
    resolvedAt: Date | null;
    resolveConditions: IConditionEvaluations | null;
  } | null;
  automation: IAutomationEventPayload;
  occurredAt: Date;
}

/** Receives the messages notification actions decide to send, inside the transaction that records the change behind them. */
export interface INotificationSink {
  enqueueAsync(transaction: ISprootTransaction, message: NotificationMessage): Promise<void>;
}
