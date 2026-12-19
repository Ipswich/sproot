import winston from "winston";
import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";
import { IAutomationEventPayload } from "@sproot/common/automation/IAutomationEventPayload";
import { NotificationMessageKind } from "./NotificationStateMachine";

export interface NotificationMessage {
  kind: NotificationMessageKind;
  action: SDBNotificationAction;
  episodeId: number | null;
  automation: IAutomationEventPayload;
  occurredAt: Date;
}

/** Receives the messages notification actions decide to send. */
export interface INotificationSink {
  sendAsync(message: NotificationMessage): Promise<void>;
}

/** Logs each message by its ids and kind. Message text is left out, since it can carry readings. */
export class LoggingNotificationSink implements INotificationSink {
  readonly #logger: winston.Logger;

  constructor(logger: winston.Logger) {
    this.#logger = logger;
  }

  async sendAsync(message: NotificationMessage): Promise<void> {
    this.#logger.info(
      `Notification ${message.kind} for notification action ${message.action.id}.`,
      {
        "sproot.notification.kind": message.kind,
        "sproot.notification.action_id": message.action.id,
        "sproot.notification.episode_id": message.episodeId,
        "sproot.automation.id": message.automation.automationId,
      },
    );
  }
}
