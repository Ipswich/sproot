import winston from "winston";
import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";
import { IActiveNotificationsResponse } from "@sproot/common/automation/IActiveNotificationResponse";
import { IActiveNotification } from "@sproot/common/automation/IActiveNotification";
import { IAutomationEventPayload } from "@sproot/common/automation/IAutomationEventPayload";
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
import type { NotificationMessageRenderer } from "./NotificationMessageRenderer";

type MessageRenderer = Pick<NotificationMessageRenderer, "renderAsync">;

/**
 * The notifications shown in the app: one for each action with an open episode, so an entry
 * appears once the trigger delay has passed and stays until the episode resolves.
 */
export class NotificationActionManager implements Disposable {
  #notificationActionsRepository: INotificationActionsRepository;
  #eventBus: IEventBus;
  #logger: winston.Logger;
  #lastRunAt: number | null = null;
  #actions: SDBNotificationAction[] = [];
  #latestEvaluations: ReadonlyMap<number, IAutomationEventPayload> = new Map();
  #triggeredAutomationIds: ReadonlySet<number> = new Set();
  #openEpisodeFor: (actionId: number) => OpenEpisodeState | null;
  #renderer: MessageRenderer | null;
  #listenerCleanupFunction: () => void;

  static async createInstanceAsync(
    notificationActionsRepository: INotificationActionsRepository,
    eventBus: IEventBus,
    logger: winston.Logger,
    openEpisodeFor: (actionId: number) => OpenEpisodeState | null = () => null,
    renderer: MessageRenderer | null = null,
  ): Promise<NotificationActionManager> {
    const manager = new NotificationActionManager(
      notificationActionsRepository,
      eventBus,
      logger,
      openEpisodeFor,
      renderer,
    );
    await manager.#reloadActionsAsync();
    return manager;
  }

  private constructor(
    notificationActionsRepository: INotificationActionsRepository,
    eventBus: IEventBus,
    logger: winston.Logger,
    openEpisodeFor: (actionId: number) => OpenEpisodeState | null,
    renderer: MessageRenderer | null,
  ) {
    this.#notificationActionsRepository = notificationActionsRepository;
    this.#openEpisodeFor = openEpisodeFor;
    this.#renderer = renderer;
    this.#eventBus = eventBus;
    this.#logger = logger;

    const actionAddedListener = (event: NotificationActionAddedEvent) => {
      this.#upsertAction(event.payload.action);
    };

    const actionUpdatedListener = (event: NotificationActionUpdatedEvent) => {
      this.#upsertAction(event.payload.action);
    };

    const actionDeletedListener = (event: NotificationActionDeletedEvent) => {
      this.#actions = this.#actions.filter((action) => action.id !== event.payload.actionId);
    };

    const automationListener = (event: AutomationsEvaluatedEvent) => {
      this.#lastRunAt = event.occurredAt.getTime();
      this.#latestEvaluations = event.payload.evaluated;
      this.#triggeredAutomationIds = new Set(event.payload.triggered.keys());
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

  async getActiveNotificationsAsync(now = new Date()): Promise<IActiveNotificationsResponse> {
    const notifications: IActiveNotification[] = [];
    for (const action of this.#actions) {
      const episode = this.#openEpisodeFor(action.id);
      const evaluation = this.#latestEvaluations.get(action.automationId);
      if (episode == null || evaluation == null) {
        continue;
      }
      const { subject, content } = await this.#renderAsync(action, episode, evaluation, now);
      notifications.push({
        notificationId: action.id,
        subject,
        content,
        payload: evaluation,
        conditionsMet:
          episode.unknownSince != null
            ? null
            : this.#triggeredAutomationIds.has(action.automationId),
        episode: {
          id: episode.id,
          triggeredAt: episode.triggeredAt.toISOString(),
          unknownSince: episode.unknownSince?.toISOString() ?? null,
        },
      });
    }
    return { lastRunAt: this.#lastRunAt ?? 0, notifications };
  }

  async #renderAsync(
    action: SDBNotificationAction,
    episode: OpenEpisodeState,
    evaluation: IAutomationEventPayload,
    now: Date,
  ): Promise<{ subject: string; content: string }> {
    if (this.#renderer == null) {
      return { subject: action.subject, content: action.content };
    }
    try {
      const rendered = await this.#renderer.renderAsync({
        kind: "triggered",
        action,
        episodeId: episode.id,
        episode: {
          triggeredAt: episode.triggeredAt,
          triggerConditions: episode.triggerConditions,
          resolvedAt: null,
          resolveConditions: null,
        },
        automation: evaluation,
        occurredAt: now,
      });
      return { subject: rendered.title, content: rendered.body };
    } catch (error) {
      this.#logger.error(`Could not render notification action ${action.id} for the app.`, {
        err: error,
      });
      return { subject: action.subject, content: action.content };
    }
  }

  async #reloadActionsAsync(): Promise<void> {
    try {
      this.#actions = await this.#notificationActionsRepository.getAllAsync();
    } catch (error) {
      this.#logger.error("Error reloading actions for notifications", { err: error });
    }
  }

  #upsertAction(nextAction: SDBNotificationAction): void {
    const nextActions = this.#actions.filter((action) => action.id !== nextAction.id);
    nextActions.push(nextAction);
    this.#actions = nextActions.sort((left, right) => left.id - right.id);
  }

  [Symbol.dispose](): void {
    this.#listenerCleanupFunction();
  }
}
