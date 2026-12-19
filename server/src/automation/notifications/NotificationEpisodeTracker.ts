import winston from "winston";
import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";
import { SDBNotificationEpisode } from "@sproot/common/database/SDBNotificationEpisode";
import { NOTIFICATION_STARTUP_GRACE_MS } from "@sproot/common/utility/Constants";
import type { ISprootDB } from "../../database/ISprootDB";
import { SETTINGS } from "../../database/settings/SettingsSchema";
import { IEventBus } from "../../eventbus/IEventBus";
import { Events } from "../../eventbus/events/Events";
import { AutomationsEvaluatedEvent } from "../../eventbus/events/automations/AutomationsEvaluatedEvent";
import { durationToMilliseconds } from "../../utils/DurationValidation";
import { INotificationSink, NotificationMessage } from "./NotificationSink";
import {
  classifyEvaluation,
  INITIAL_TRACKER_STATE,
  NotificationStep,
  NotificationTiming,
  NotificationTrackerState,
  OpenEpisodeState,
  stepNotification,
  stopNotification,
} from "./NotificationStateMachine";

type TrackerDB = Pick<
  ISprootDB,
  "automations" | "notificationEpisodes" | "settings" | "runInTransactionAsync"
>;

function toOpenEpisodeState(episode: SDBNotificationEpisode): OpenEpisodeState {
  return {
    id: episode.id,
    triggeredAt: episode.triggeredAt,
    triggerConditions: episode.triggerConditions,
    notifiedAt: episode.notifiedAt,
    lastNotifiedAt: episode.lastNotifiedAt,
    unknownSince: episode.unknownSince,
  };
}

function toTiming(action: SDBNotificationAction): NotificationTiming {
  return {
    triggerDelayMs: action.triggerDelaySeconds * 1000,
    resolveDelayMs: action.resolveDelaySeconds * 1000,
    cooldownMs: action.cooldownSeconds * 1000,
    renotifyMs: action.renotifySeconds == null ? null : action.renotifySeconds * 1000,
    notifyOnResolve: action.notifyOnResolve,
  };
}

function staleAfterMilliseconds(value: string | null | undefined): number | null {
  return value == null ? null : durationToMilliseconds(value);
}

/**
 * Tracks each notification action's episodes from automation evaluations, persists them, and
 * passes the messages they call for to a sink in the same transaction. Work runs one item at a
 * time, off the publisher's path, so slow persistence never delays automation evaluation.
 *
 * Only the latest evaluation waiting to be handled is kept, and one no newer than an evaluation
 * already handled is ignored.
 */
export class NotificationEpisodeTracker implements Disposable {
  readonly #db: TrackerDB;
  readonly #sink: INotificationSink;
  readonly #logger: winston.Logger;
  readonly #startedAt: Date;
  readonly #unsubscribe: () => void;
  #staleAfterMs: number | null = null;
  #actions = new Map<number, SDBNotificationAction>();
  #states = new Map<number, NotificationTrackerState>();
  #queue: Promise<void> = Promise.resolve();
  #pendingEvaluation: AutomationsEvaluatedEvent | null = null;
  #lastEvaluatedAt: number | null = null;
  #failingActionIds = new Set<number>();

  static async createInstanceAsync(
    db: TrackerDB,
    eventBus: IEventBus,
    sink: INotificationSink,
    logger: winston.Logger,
    startedAt = new Date(),
  ): Promise<NotificationEpisodeTracker> {
    const tracker = new NotificationEpisodeTracker(db, eventBus, sink, logger, startedAt);
    await tracker.#loadAsync();
    return tracker;
  }

  private constructor(
    db: TrackerDB,
    eventBus: IEventBus,
    sink: INotificationSink,
    logger: winston.Logger,
    startedAt: Date,
  ) {
    this.#db = db;
    this.#sink = sink;
    this.#logger = logger;
    this.#startedAt = startedAt;

    const unsubscribers = [
      eventBus.subscribe(Events.AUTOMATIONS_EVALUATED_EVENT, (event) => {
        this.#queueEvaluation(event);
      }),
      eventBus.subscribe(Events.NOTIFICATION_ACTION_ADDED_EVENT, (event) => {
        this.#enqueue(async () => this.#setAction(event.payload.action));
      }),
      eventBus.subscribe(Events.NOTIFICATION_ACTION_UPDATED_EVENT, (event) => {
        this.#enqueue(async () => this.#setAction(event.payload.action));
      }),
      eventBus.subscribe(Events.NOTIFICATION_ACTION_DELETED_EVENT, (event) => {
        this.#enqueue(async () => {
          this.#actions.delete(event.payload.actionId);
          this.#states.delete(event.payload.actionId);
        });
      }),
      eventBus.subscribe(Events.NOTIFICATIONS_STALE_AFTER_UPDATED, (event) => {
        this.#staleAfterMs = staleAfterMilliseconds(event.payload.value);
      }),
    ];
    this.#unsubscribe = () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }

  /** The action's open episode, or null when it has none. */
  openEpisodeFor(actionId: number): OpenEpisodeState | null {
    return this.#states.get(actionId)?.episode ?? null;
  }

  async #loadAsync(): Promise<void> {
    const [actions, openEpisodes, lastNotifiedAt, dataUnavailableNotifiedAt, staleAfter] =
      await Promise.all([
        this.#db.automations.actions.notification.getAllAsync(),
        this.#db.notificationEpisodes.getOpenAsync(),
        this.#db.notificationEpisodes.getLastNotifiedAtAsync(),
        this.#db.automations.actions.notification.getDataUnavailableNotifiedAtAsync(),
        this.#db.settings.getAsync(SETTINGS.notifications.stale_after),
      ]);
    this.#staleAfterMs = staleAfterMilliseconds(staleAfter);
    const openByAction = new Map(
      openEpisodes.map((episode) => [episode.notificationActionId, episode]),
    );
    for (const action of actions) {
      const openEpisode = openByAction.get(action.id);
      this.#actions.set(action.id, action);
      this.#states.set(action.id, {
        current: null,
        unknownSince: null,
        episode: openEpisode == null ? null : toOpenEpisodeState(openEpisode),
        lastTriggerNotifiedAt: lastNotifiedAt.get(action.id) ?? null,
        dataUnavailableNotifiedAt: dataUnavailableNotifiedAt.get(action.id) ?? null,
      });
    }
  }

  /** Resolves once all queued work, including work queued while waiting, has finished. */
  async whenIdleAsync(): Promise<void> {
    let queue: Promise<void>;
    do {
      queue = this.#queue;
      await queue;
    } while (queue !== this.#queue);
  }

  #enqueue(work: () => Promise<void>): void {
    this.#queue = this.#queue.then(work).catch((err) => {
      this.#logger.error("Error tracking notification episodes", { err });
    });
  }

  /** Replaces the evaluation waiting to be handled, queueing a run only when none is waiting. */
  #queueEvaluation(event: AutomationsEvaluatedEvent): void {
    const alreadyQueued = this.#pendingEvaluation != null;
    this.#pendingEvaluation = event;
    if (alreadyQueued) {
      return;
    }
    this.#enqueue(async () => {
      const pending = this.#pendingEvaluation;
      this.#pendingEvaluation = null;
      if (pending != null) {
        await this.#handleEvaluationAsync(pending);
      }
    });
  }

  #setAction(action: SDBNotificationAction): void {
    this.#actions.set(action.id, action);
    if (!this.#states.has(action.id)) {
      this.#states.set(action.id, INITIAL_TRACKER_STATE);
    }
  }

  async #handleEvaluationAsync(event: AutomationsEvaluatedEvent): Promise<void> {
    const now = event.occurredAt;
    if (this.#lastEvaluatedAt != null && now.getTime() <= this.#lastEvaluatedAt) {
      return;
    }
    this.#lastEvaluatedAt = now.getTime();
    const ignoreUnknown = now.getTime() - this.#startedAt.getTime() < NOTIFICATION_STARTUP_GRACE_MS;

    for (const action of this.#actions.values()) {
      const state = this.#states.get(action.id) ?? INITIAL_TRACKER_STATE;
      const automation = event.payload.evaluated.get(action.automationId);
      const step =
        automation == null
          ? stopNotification(state, now)
          : stepNotification(
              state,
              classifyEvaluation(
                automation,
                event.payload.triggered.has(action.automationId),
                now,
                this.#staleAfterMs,
              ),
              automation.conditions,
              now,
              toTiming(action),
              ignoreUnknown,
            );
      if (step.effects.length === 0) {
        this.#states.set(action.id, step.state);
        continue;
      }

      try {
        await this.#applyAsync(action, state, step, event);
      } catch (err) {
        if (!this.#failingActionIds.has(action.id)) {
          this.#failingActionIds.add(action.id);
          this.#logger.error(`Could not update notification action ${action.id}.`, { err });
        }
        this.#states.set(action.id, {
          ...state,
          current: step.state.current,
          unknownSince: step.state.unknownSince,
          episode: await this.#reloadOpenEpisodeAsync(action.id, state.episode),
        });
        continue;
      }
      if (this.#failingActionIds.delete(action.id)) {
        this.#logger.info(`Notification action ${action.id} is being updated again.`);
      }
      this.#states.set(action.id, step.state);
    }
  }

  /**
   * The action's open episode as stored, so a failure caused by an episode the tracker did not
   * know about is not repeated. Keeps `fallback` when the database cannot be read.
   */
  async #reloadOpenEpisodeAsync(
    actionId: number,
    fallback: OpenEpisodeState | null,
  ): Promise<OpenEpisodeState | null> {
    try {
      const open = (await this.#db.notificationEpisodes.getOpenAsync()).find(
        (episode) => episode.notificationActionId === actionId,
      );
      return open == null ? null : toOpenEpisodeState(open);
    } catch {
      return fallback;
    }
  }

  /** Persists a step's effects and queues its messages in one transaction. */
  async #applyAsync(
    action: SDBNotificationAction,
    previous: NotificationTrackerState,
    step: NotificationStep,
    event: AutomationsEvaluatedEvent,
  ): Promise<void> {
    const automation = event.payload.evaluated.get(action.automationId);
    await this.#db.runInTransactionAsync(async (transaction) => {
      let episodeId = previous.episode?.id ?? null;
      let episode: NotificationMessage["episode"] =
        previous.episode == null
          ? null
          : {
              triggeredAt: previous.episode.triggeredAt,
              triggerConditions: previous.episode.triggerConditions,
              resolvedAt: null,
              resolveConditions: null,
            };
      for (const effect of step.effects) {
        switch (effect.type) {
          case "open_episode":
            episodeId = await transaction.notificationEpisodes.openAsync(
              action.id,
              effect.triggeredAt,
              effect.conditions,
              effect.notifiedAt,
            );
            step.state.episode!.id = episodeId;
            episode = {
              triggeredAt: effect.triggeredAt,
              triggerConditions: effect.conditions,
              resolvedAt: null,
              resolveConditions: null,
            };
            break;
          case "update_episode":
            await transaction.notificationEpisodes.updateAsync(episodeId!, effect.changes);
            break;
          case "close_episode":
            await transaction.notificationEpisodes.closeAsync(
              episodeId!,
              effect.resolvedAt,
              effect.conditions,
              effect.endReason,
            );
            episode =
              episode == null
                ? null
                : {
                    ...episode,
                    resolvedAt: effect.resolvedAt,
                    resolveConditions: effect.conditions,
                  };
            break;
          case "set_data_unavailable_notified_at":
            await transaction.notificationActions.setDataUnavailableNotifiedAtAsync(
              action.id,
              effect.notifiedAt,
            );
            break;
          case "send":
            await this.#sink.enqueueAsync(transaction, {
              kind: effect.kind,
              action,
              episodeId,
              episode,
              automation: automation!,
              occurredAt: event.occurredAt,
            });
            break;
        }
      }
    });
  }

  [Symbol.dispose](): void {
    this.#unsubscribe();
  }
}
