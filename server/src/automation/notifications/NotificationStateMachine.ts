import {
  IAutomationEventPayload,
  IConditionEvaluation,
  IConditionEvaluations,
} from "@sproot/common/automation/IAutomationEventPayload";
import { NotificationEpisodeEndReason } from "@sproot/common/notifications/NotificationEpisode";
import { NotificationEpisodeChanges } from "../../database/repositories/notifications/INotificationEpisodesRepository";

/** What one evaluation says about a notification action's automation. */
export type NotificationInputState = "triggered" | "clear" | "unknown";

export type NotificationMessageKind =
  "triggered" | "resolved" | "renotify" | "data_unavailable" | "data_restored";

export interface NotificationTiming {
  triggerDelayMs: number;
  resolveDelayMs: number;
  cooldownMs: number;
  renotifyMs: number | null;
  notifyOnResolve: boolean;
}

export interface OpenEpisodeState {
  id: number;
  triggeredAt: Date;
  triggerConditions: IConditionEvaluations;
  notifiedAt: Date | null;
  lastNotifiedAt: Date | null;
  unknownSince: Date | null;
}

export interface NotificationTrackerState {
  /** The input state of the latest evaluation, when it began, and the conditions at that moment. */
  current: { state: NotificationInputState; since: Date; conditions: IConditionEvaluations } | null;
  episode: OpenEpisodeState | null;
  /** When a trigger message was last sent for any of the action's episodes. */
  lastTriggerNotifiedAt: Date | null;
  dataUnavailableNotifiedAt: Date | null;
}

export type NotificationEffect =
  | {
      type: "open_episode";
      triggeredAt: Date;
      conditions: IConditionEvaluations;
      notifiedAt: Date | null;
    }
  | { type: "update_episode"; changes: NotificationEpisodeChanges }
  | {
      type: "close_episode";
      resolvedAt: Date;
      conditions: IConditionEvaluations | null;
      endReason: NotificationEpisodeEndReason;
    }
  | { type: "set_data_unavailable_notified_at"; notifiedAt: Date | null }
  | { type: "send"; kind: NotificationMessageKind };

export interface NotificationStep {
  state: NotificationTrackerState;
  /** Applied in order; `update_episode` and `close_episode` refer to the episode open before them or opened by an earlier effect. */
  effects: NotificationEffect[];
}

export const INITIAL_TRACKER_STATE: NotificationTrackerState = {
  current: null,
  episode: null,
  lastTriggerNotifiedAt: null,
  dataUnavailableNotifiedAt: null,
};

function isStale(
  evaluation: IConditionEvaluation,
  now: Date,
  staleAfterMs: number | null,
): boolean {
  if (evaluation.condition.kind !== "sensor" && evaluation.condition.kind !== "output") {
    return false;
  }
  if (evaluation.observedAt == null) {
    return true;
  }
  return staleAfterMs != null && now.getTime() - Date.parse(evaluation.observedAt) > staleAfterMs;
}

/**
 * Classifies one evaluation. A triggered automation stays triggered when only conditions that
 * were not met have stale or missing data, since those did not cause the trigger; any other
 * evaluation with stale or missing data is unknown.
 */
export function classifyEvaluation(
  payload: IAutomationEventPayload,
  triggered: boolean,
  now: Date,
  staleAfterMs: number | null,
): NotificationInputState {
  const { allOf, anyOf, oneOf } = payload.conditions;
  const stale = [...allOf, ...anyOf, ...oneOf].filter((evaluation) =>
    isStale(evaluation, now, staleAfterMs),
  );
  if (stale.length === 0) {
    return triggered ? "triggered" : "clear";
  }
  if (triggered && stale.every((evaluation) => !evaluation.result)) {
    return "triggered";
  }
  return "unknown";
}

/**
 * Advances an action's state by one evaluation. Episodes record when the input state began, so a
 * trigger delay of five minutes still records the time the conditions first held. While
 * `ignoreUnknown` is true, as it is just after startup, an unknown input changes nothing.
 */
export function stepNotification(
  state: NotificationTrackerState,
  input: NotificationInputState,
  conditions: IConditionEvaluations,
  now: Date,
  timing: NotificationTiming,
  ignoreUnknown: boolean,
): NotificationStep {
  const current =
    state.current?.state === input ? state.current : { state: input, since: now, conditions };
  const heldMs = now.getTime() - current.since.getTime();
  const effects: NotificationEffect[] = [];
  let episode = state.episode == null ? null : { ...state.episode };
  let lastTriggerNotifiedAt = state.lastTriggerNotifiedAt;
  let dataUnavailableNotifiedAt = state.dataUnavailableNotifiedAt;
  const episodeChanges: NotificationEpisodeChanges = {};
  const cooldownOver = () =>
    lastTriggerNotifiedAt == null ||
    now.getTime() - lastTriggerNotifiedAt.getTime() >= timing.cooldownMs;

  if (input === "unknown") {
    if (!ignoreUnknown) {
      if (episode != null && episode.unknownSince == null) {
        episode.unknownSince = current.since;
        episodeChanges.unknownSince = current.since;
      }
      if (dataUnavailableNotifiedAt == null) {
        dataUnavailableNotifiedAt = now;
        effects.push({ type: "set_data_unavailable_notified_at", notifiedAt: now });
        effects.push({ type: "send", kind: "data_unavailable" });
      }
    }
  } else {
    if (dataUnavailableNotifiedAt != null) {
      dataUnavailableNotifiedAt = null;
      effects.push({ type: "set_data_unavailable_notified_at", notifiedAt: null });
      effects.push({ type: "send", kind: "data_restored" });
    }
    if (episode != null && episode.unknownSince != null) {
      episode.unknownSince = null;
      episodeChanges.unknownSince = null;
    }

    if (input === "triggered") {
      if (episode == null && heldMs >= timing.triggerDelayMs) {
        const notifiedAt = cooldownOver() ? now : null;
        effects.push({
          type: "open_episode",
          triggeredAt: current.since,
          conditions: current.conditions,
          notifiedAt,
        });
        episode = {
          id: 0,
          triggeredAt: current.since,
          triggerConditions: current.conditions,
          notifiedAt,
          lastNotifiedAt: notifiedAt,
          unknownSince: null,
        };
        if (notifiedAt != null) {
          lastTriggerNotifiedAt = now;
          effects.push({ type: "send", kind: "triggered" });
        }
      } else if (episode != null && episode.notifiedAt == null) {
        if (cooldownOver()) {
          episode.notifiedAt = now;
          episode.lastNotifiedAt = now;
          episodeChanges.notifiedAt = now;
          episodeChanges.lastNotifiedAt = now;
          lastTriggerNotifiedAt = now;
          effects.push({ type: "send", kind: "triggered" });
        }
      } else if (
        episode != null &&
        timing.renotifyMs != null &&
        episode.lastNotifiedAt != null &&
        now.getTime() - episode.lastNotifiedAt.getTime() >= timing.renotifyMs
      ) {
        episode.lastNotifiedAt = now;
        episodeChanges.lastNotifiedAt = now;
        effects.push({ type: "send", kind: "renotify" });
      }
    }
  }

  if (Object.keys(episodeChanges).length > 0) {
    effects.push({ type: "update_episode", changes: episodeChanges });
  }

  if (input === "clear" && episode != null && heldMs >= timing.resolveDelayMs) {
    effects.push({
      type: "close_episode",
      resolvedAt: current.since,
      conditions: current.conditions,
      endReason: "resolved",
    });
    if (episode.notifiedAt != null && timing.notifyOnResolve) {
      effects.push({ type: "send", kind: "resolved" });
    }
    episode = null;
  }

  return {
    state: { current, episode, lastTriggerNotifiedAt, dataUnavailableNotifiedAt },
    effects,
  };
}

/** Ends an action's tracking when its automation is no longer evaluated, without sending anything. */
export function stopNotification(state: NotificationTrackerState, now: Date): NotificationStep {
  const effects: NotificationEffect[] = [];
  if (state.episode != null) {
    effects.push({
      type: "close_episode",
      resolvedAt: now,
      conditions: null,
      endReason: "automation_disabled",
    });
  }
  if (state.dataUnavailableNotifiedAt != null) {
    effects.push({ type: "set_data_unavailable_notified_at", notifiedAt: null });
  }
  return {
    state: {
      current: null,
      episode: null,
      lastTriggerNotifiedAt: state.lastTriggerNotifiedAt,
      dataUnavailableNotifiedAt: null,
    },
    effects,
  };
}
