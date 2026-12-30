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
  /**
   * The latest triggered or clear input, when it began, and the conditions at that moment. An
   * unknown input leaves it in place, so a gap in the data does not restart a delay.
   */
  current: {
    state: Exclude<NotificationInputState, "unknown">;
    since: Date;
    conditions: IConditionEvaluations;
  } | null;
  /** When the input became unknown, or null while it is known. */
  unknownSince: Date | null;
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
  /**
   * Applied in order; `update_episode` and `close_episode` refer to the episode open before them or
   * opened by an earlier effect.
   */
  effects: NotificationEffect[];
}

export const INITIAL_TRACKER_STATE: NotificationTrackerState = {
  current: null,
  unknownSince: null,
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

/** A condition or group result where stale or missing data leaves it undecided (null). */
type Tristate = boolean | null;

function allOf(values: Tristate[]): Tristate {
  if (values.includes(false)) return false;
  return values.includes(null) ? null : true;
}

function anyOf(values: Tristate[]): Tristate {
  if (values.includes(true)) return true;
  return values.includes(null) ? null : false;
}

function oneOf(values: Tristate[]): Tristate {
  const met = values.filter((value) => value === true).length;
  if (met > 1) return false;
  if (values.includes(null)) return null;
  return met === 1;
}

/**
 * Classifies one evaluation. A condition with stale or missing data could be either met or not,
 * so the evaluation is unknown only when that could change the automation's result; otherwise it
 * follows `triggered`. Groups and the operator combine as in `Conditions.evaluate`, where an empty
 * group counts as met for "and" and not met for "or".
 */
export function classifyEvaluation(
  payload: IAutomationEventPayload,
  triggered: boolean,
  now: Date,
  staleAfterMs: number | null,
): NotificationInputState {
  const toTristate = (evaluation: IConditionEvaluation): Tristate =>
    isStale(evaluation, now, staleAfterMs) ? null : evaluation.result;
  const emptyGroup = payload.operator === "and";
  const group = (evaluations: IConditionEvaluation[], combine: (values: Tristate[]) => Tristate) =>
    evaluations.length === 0 ? emptyGroup : combine(evaluations.map(toTristate));
  const groups = [
    group(payload.conditions.allOf, allOf),
    group(payload.conditions.anyOf, anyOf),
    group(payload.conditions.oneOf, oneOf),
  ];
  const result = payload.operator === "and" ? allOf(groups) : anyOf(groups);
  if (result == null) {
    return "unknown";
  }
  return triggered ? "triggered" : "clear";
}

/**
 * Advances an action's state by one evaluation. Episodes record when the input state began, so a
 * trigger delay of five minutes still records the time the conditions first held. A stretch of
 * unknown input between two evaluations with the same result counts toward that result's delay.
 * While `ignoreUnknown` is true, as it is just after startup, an unknown input changes nothing.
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
    input === "unknown" || state.current?.state === input
      ? state.current
      : { state: input, since: now, conditions };
  const unknownSince = input === "unknown" ? (state.unknownSince ?? now) : null;
  const heldMs = current == null ? 0 : now.getTime() - current.since.getTime();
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
        episode.unknownSince = unknownSince;
        episodeChanges.unknownSince = unknownSince;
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

    if (input === "triggered" && current != null) {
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

  if (input === "clear" && current != null && episode != null && heldMs >= timing.resolveDelayMs) {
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
    state: { current, unknownSince, episode, lastTriggerNotifiedAt, dataUnavailableNotifiedAt },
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
      unknownSince: null,
      episode: null,
      lastTriggerNotifiedAt: state.lastTriggerNotifiedAt,
      dataUnavailableNotifiedAt: null,
    },
    effects,
  };
}
