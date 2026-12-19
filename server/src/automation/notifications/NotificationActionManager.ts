import { NotificationAction } from "./NotificationAction";
import winston from "winston";
import { IActiveNotificationsResponse } from "@sproot/automation/IActiveNotificationResponse";
import { IActiveNotification } from "@sproot/automation/IActiveNotification";
import { IEventBus } from "../../eventbus/IEventBus";
import { Events } from "../../eventbus/events/Events";
import { AutomationsEvaluatedEvent } from "../../eventbus/events/automations/AutomationsEvaluatedEvent";
import {
  NotificationActionDeletedEvent,
  NotificationActionAddedEvent,
  NotificationActionUpdatedEvent,
} from "../../eventbus/events/actions/NotificationActionEvents";
import type { INotificationActionsRepository } from "../../database/repositories/automations/actions/INotificationActionsRepository";
import type { OpenEpisodeState } from "./NotificationStateMachine";

export class NotificationActionManager implements Disposable {
  #notificationActionsRepository: INotificationActionsRepository;
  #eventBus: IEventBus;
  #logger: winston.Logger;
  #lastRunAt: number | null = null;
  #actions: NotificationAction[] = [];
  #activeNotifications: Map<number, Omit<IActiveNotification, "episode">> = new Map();
  #openEpisodeFor: (actionId: number) => OpenEpisodeState | null;
  #listenerCleanupFunction: () => void;

  static async createInstanceAsync(
    notificationActionsRepository: INotificationActionsRepository,
    eventBus: IEventBus,
    logger: winston.Logger,
    openEpisodeFor: (actionId: number) => OpenEpisodeState | null = () => null,
  ): Promise<NotificationActionManager> {
    const manager = new NotificationActionManager(
      notificationActionsRepository,
      eventBus,
      logger,
      openEpisodeFor,
    );
    await manager.#reloadActionsAsync();
    return manager;
  }

  private constructor(
    notificationActionsRepository: INotificationActionsRepository,
    eventBus: IEventBus,
    logger: winston.Logger,
    openEpisodeFor: (actionId: number) => OpenEpisodeState | null,
  ) {
    this.#notificationActionsRepository = notificationActionsRepository;
    this.#openEpisodeFor = openEpisodeFor;
    this.#eventBus = eventBus;
    this.#logger = logger;

    const actionAddedListener = (event: NotificationActionAddedEvent) => {
      this.#upsertAction(new NotificationAction(event.payload.action));
    };

    const actionUpdatedListener = (event: NotificationActionUpdatedEvent) => {
      this.#upsertAction(new NotificationAction(event.payload.action));
    };

    const actionDeletedListener = (event: NotificationActionDeletedEvent) => {
      this.#actions = this.#actions.filter((action) => action.id !== event.payload.actionId);
    };

    const automationListener = (event: AutomationsEvaluatedEvent) => {
      try {
        this.#handleAutomationEvent(event);
      } catch (error) {
        this.#logger.error("Error handling automation event for notifications", { err: error });
      }
    };

    const actionAddedUnsubscribe = this.#eventBus.subscribe(
      Events.NOTIFICATION_ACTION_ADDED_EVENT,
      actionAddedListener,
    );
    const actionUpdatedUnsubscribe = this.#eventBus.subscribe(
      Events.NOTIFICATION_ACTION_UPDATED_EVENT,
      actionUpdatedListener,
    );
    const actionDeletedUnsubscribe = this.#eventBus.subscribe(
      Events.NOTIFICATION_ACTION_DELETED_EVENT,
      actionDeletedListener,
    );
    const automationUnsubscribe = this.#eventBus.subscribe(
      Events.AUTOMATIONS_EVALUATED_EVENT,
      automationListener,
    );

    this.#listenerCleanupFunction = () => {
      actionAddedUnsubscribe();
      actionUpdatedUnsubscribe();
      actionDeletedUnsubscribe();
      automationUnsubscribe();
    };
  }

  get activeNotifications(): IActiveNotificationsResponse {
    return {
      lastRunAt: this.#lastRunAt ?? 0,
      notifications: Array.from(this.#activeNotifications.values(), (notification) => {
        const episode = this.#openEpisodeFor(notification.notificationId);
        return {
          ...notification,
          episode:
            episode == null
              ? null
              : {
                  id: episode.id,
                  triggeredAt: episode.triggeredAt.toISOString(),
                  unknownSince: episode.unknownSince?.toISOString() ?? null,
                },
        };
      }),
    };
  }

  /**
   * Reload notification actions from the database
   */
  async #reloadActionsAsync(): Promise<void> {
    try {
      const notificationActions = await this.#notificationActionsRepository.getAllAsync();
      this.#actions = notificationActions.map((action) => new NotificationAction(action));
    } catch (error) {
      this.#logger.error("Error reloading actions for notifications", { err: error });
    }
  }

  #upsertAction(nextAction: NotificationAction): void {
    const nextActions = this.#actions.filter((action) => action.id !== nextAction.id);
    nextActions.push(nextAction);
    this.#actions = nextActions.sort((left, right) => left.id - right.id);
  }

  /**
   * Handle automation events.
   * @param event The automation event containing triggered automations
   */
  #handleAutomationEvent(event: AutomationsEvaluatedEvent, now: Date = event.occurredAt): void {
    this.#lastRunAt = now.getTime();

    // Find which automations have actions on this output
    const triggeredActions: Omit<IActiveNotification, "episode">[] = [];

    // Loop through all actions and check if their automation was triggered
    for (const action of this.#actions) {
      if (event.payload.triggered.has(action.automationId)) {
        const payload = event.payload.triggered.get(action.automationId);
        if (!payload) {
          continue;
        }

        triggeredActions.push({
          notificationId: action.id,
          subject: action.subject,
          content: action.content,
          payload,
        });
      }
    }

    // Store active notifications for retrieval by API or other consumers
    this.#activeNotifications = triggeredActions.reduce((map, action) => {
      map.set(action.notificationId, action);
      return map;
    }, new Map<number, Omit<IActiveNotification, "episode">>());
  }

  [Symbol.dispose](): void {
    this.#listenerCleanupFunction();
  }
}
