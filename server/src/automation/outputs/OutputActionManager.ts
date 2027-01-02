import type { IOutputActionsRepository } from "../../database/repositories/automations/actions/IOutputActionsRepository";
import { IAutomationEventPayload } from "../IAutomationEventPayload";
import { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";
import { OutputAction } from "./OutputAction";
import winston from "winston";
import { context } from "@opentelemetry/api";
import { IEventBus } from "../../eventbus/IEventBus";
import { Events } from "../../eventbus/events/Events";
import { AutomationsEvaluatedEvent } from "../../eventbus/events/automations/AutomationsEvaluatedEvent";
import {
  OutputActionDeletedEvent,
  OutputActionAddedEvent,
} from "../../eventbus/events/actions/OutputActionEvents";
import {
  OutputActionConflict,
  OutputActionParticipant,
  OutputActionWarning,
} from "../../outputs/base/IOutputBase";
import {
  BLOCK_REASON_ATTRIBUTE,
  OUTCOME_ATTRIBUTE,
  OutputActionBlockReason,
  OutputActionOutcome,
  recordOutputAction,
} from "../../telemetry/Metrics";
import { AUTOMATION_OUTPUT_ACTION_SPAN, withSpanAsync } from "../../telemetry/Spans";

const OUTPUT_ACTION_PRECEDENCE_PRIORITY: Record<OutputActionPrecedence, number> = {
  Normal: 200,
  High: 500,
  Emergency: 800,
};

/** Sends a value to the output; resolves to whether the output acted on it. */
export type OutputActionFunction = (result: number | undefined) => Promise<boolean>;

const NO_DESIRED_VALUE = Symbol("no desired value");

type OutputActionResolution = {
  value: number | undefined;
  triggeredBy: OutputActionParticipant[];
  conflict: OutputActionConflict | null;
  automationIds: number[];
  movesByItself: boolean;
  /** Whether an action has no value yet, because its sensor may still give a first reading. */
  isWaiting: boolean;
};

type OutputActionChange = {
  value: number | undefined;
  automationIds: number[];
  outcome: OutputActionOutcome;
  blockReason?: OutputActionBlockReason;
  timeoutRemainingSeconds?: number;
};

type OutputActionDecision = { value: number | undefined; change: OutputActionChange | null };

export class OutputActionManager implements Disposable {
  #outputId: number;
  #outputActionsRepository: IOutputActionsRepository;
  #eventBus: IEventBus;
  #logger: winston.Logger;
  #lastRunAt: number | null = null;
  #lastActionValue: number | undefined = undefined;
  #lastDesiredSource: string | null = null;
  #lastDesiredValue: number | undefined | typeof NO_DESIRED_VALUE = NO_DESIRED_VALUE;
  #actionMap: Map<number, OutputAction> = new Map();
  #actionWarnings: OutputActionWarning[] = [];
  #activeConflict: OutputActionConflict | null = null;
  #triggeredBy: OutputActionParticipant[] = [];
  #automationTimeout: number;
  #triggeredActionFunction: OutputActionFunction;
  #isPwm: () => boolean;
  #listenerCleanupFunction: () => void;
  #pendingAction: Promise<void> = Promise.resolve();

  static async createInstanceAsync(
    outputId: number,
    actionFunction: OutputActionFunction,
    eventBus: IEventBus,
    outputActionsRepository: IOutputActionsRepository,
    logger: winston.Logger,
    automationTimeout: number,
    isPwm: () => boolean = () => true,
  ): Promise<OutputActionManager> {
    const manager = new OutputActionManager(
      outputId,
      actionFunction,
      eventBus,
      outputActionsRepository,
      logger,
      automationTimeout,
      isPwm,
    );
    await manager.#reloadActionsAsync();
    return manager;
  }

  private constructor(
    outputId: number,
    actionFunction: OutputActionFunction,
    eventBus: IEventBus,
    outputActionsRepository: IOutputActionsRepository,
    logger: winston.Logger,
    automationTimeout: number,
    isPwm: () => boolean,
  ) {
    this.#outputId = outputId;
    this.#triggeredActionFunction = actionFunction;
    this.#eventBus = eventBus;
    this.#outputActionsRepository = outputActionsRepository;
    this.#logger = logger;
    this.#automationTimeout = automationTimeout;
    this.#isPwm = isPwm;

    const actionAddedListener = async (event: OutputActionAddedEvent) => {
      if (
        event.payload.action.outputId !== this.#outputId &&
        event.payload.previousOutputId !== this.#outputId
      ) {
        return;
      }

      await this.#reloadActionsAsync();
    };

    const actionDeletedListener = async (event: OutputActionDeletedEvent) => {
      if (event.payload.outputId !== this.#outputId) {
        return;
      }

      await this.#reloadActionsAsync();
    };

    const automationListener = async (event: AutomationsEvaluatedEvent) => {
      const eventContext = context.active();
      this.#pendingAction = this.#pendingAction
        .then(async () => {
          const { value, change } = this.#handleAutomationEvent(event);
          this.#logger.debug(
            `Received Automation event ${event.eventId} for output ${this.#outputId} - result: ${value}`,
          );
          if (change == null) {
            await this.#triggeredActionFunction(value);
            return;
          }
          await context.with(eventContext, () => this.#applyRecordedChangeAsync(value, change));
        })
        .catch((error) => {
          this.#logger.error("Error handling automation event for output", {
            "sproot.output.id": this.#outputId,
            err: error,
          });
        });
    };

    const outputActionAddedUnsubscribe = this.#eventBus.subscribe(
      Events.OUTPUT_ACTION_ADDED_EVENT,
      actionAddedListener,
    );
    const outputActionDeletedUnsubscribe = this.#eventBus.subscribe(
      Events.OUTPUT_ACTION_DELETED_EVENT,
      actionDeletedListener,
    );
    const automationUnsubscribe = this.#eventBus.subscribe(
      Events.AUTOMATIONS_EVALUATED_EVENT,
      automationListener,
    );

    this.#listenerCleanupFunction = () => {
      outputActionAddedUnsubscribe();
      outputActionDeletedUnsubscribe();
      automationUnsubscribe();
    };
  }

  set automationTimeout(timeoutSeconds: number) {
    this.#automationTimeout = timeoutSeconds;
  }

  /**
   * Takes over the timeout of the manager that this one replaces, and what it last asked the output for. Returns
   * whether that timeout is still running. If it is not, a different value that this manager has already asked for
   * stays, with the timeout it started.
   */
  continueFrom(replaced: OutputActionManager, now = Date.now()): boolean {
    if (replaced.#lastRunAt === null) {
      return false;
    }
    const isTimeoutRunning = now < replaced.#lastRunAt + this.#automationTimeout * 1000;
    const hasNewValue =
      this.#lastRunAt !== null && this.#lastActionValue !== replaced.#lastActionValue;
    if (!isTimeoutRunning && hasNewValue) {
      return false;
    }
    this.#lastRunAt = replaced.#lastRunAt;
    this.#lastActionValue = replaced.#lastActionValue;
    this.#lastDesiredSource = replaced.#lastDesiredSource;
    this.#lastDesiredValue = replaced.#lastDesiredValue;
    this.#triggeredBy = replaced.#triggeredBy;
    this.#activeConflict = replaced.#activeConflict;
    return isTimeoutRunning;
  }

  set outputId(outputId: number) {
    this.#outputId = outputId;
    void this.#reloadActionsAsync();
  }

  get lastResult(): number | undefined {
    return this.#lastActionValue;
  }

  get actionWarnings(): OutputActionWarning[] {
    return this.#actionWarnings;
  }

  get activeConflict(): OutputActionConflict | null {
    return this.#activeConflict;
  }

  get triggeredBy(): OutputActionParticipant[] {
    return this.#triggeredBy;
  }

  async #reloadActionsAsync(): Promise<void> {
    try {
      const outputActions = await this.#outputActionsRepository.getActionsByOutputIdAsync(
        this.#outputId,
      );
      this.#actionMap = new Map();

      for (const outputAction of outputActions) {
        const nextAction = new OutputAction(outputAction);
        const currentAction = this.#actionMap.get(nextAction.automationId);

        if (
          currentAction == null ||
          OUTPUT_ACTION_PRECEDENCE_PRIORITY[nextAction.precedence] >
            OUTPUT_ACTION_PRECEDENCE_PRIORITY[currentAction.precedence] ||
          (OUTPUT_ACTION_PRECEDENCE_PRIORITY[nextAction.precedence] ===
            OUTPUT_ACTION_PRECEDENCE_PRIORITY[currentAction.precedence] &&
            nextAction.id > currentAction.id)
        ) {
          this.#actionMap.set(nextAction.automationId, nextAction);
        }
      }

      this.#actionWarnings = this.#buildActionWarnings(Array.from(this.#actionMap.values()));
      this.#activeConflict = null;
    } catch (error) {
      this.#logger.error("Error reloading actions for output", {
        "sproot.output.id": this.#outputId,
        err: error,
      });
    }
  }

  #buildActionWarnings(outputActions: OutputAction[]): OutputActionWarning[] {
    const groupedActions = new Map<OutputActionPrecedence, OutputAction[]>();

    for (const action of outputActions) {
      const actions = groupedActions.get(action.precedence) ?? [];
      actions.push(action);
      groupedActions.set(action.precedence, actions);
    }

    return Array.from(groupedActions.entries())
      .filter(([, actions]) => actions.length > 1)
      .sort(
        ([left], [right]) =>
          OUTPUT_ACTION_PRECEDENCE_PRIORITY[right] - OUTPUT_ACTION_PRECEDENCE_PRIORITY[left],
      )
      .map(([precedence, actions]) => ({
        precedence,
        actions: actions.map((action) => ({
          automationId: action.automationId,
          automationName: action.automationName ?? `Automation ${action.automationId}`,
        })),
      }));
  }

  /**
   * Decides the value to send for an automation event: undefined during the timeout, during a conflict,
   * or while a sensor may still give its first reading. `change` is set when the value the automations
   * ask for changed, except for values that a curve or variation passes through during the timeout.
   */
  #handleAutomationEvent(
    event: AutomationsEvaluatedEvent,
    now: Date = event.occurredAt,
  ): OutputActionDecision {
    const nowTimestamp = now.getTime();
    const resolution = this.#resolveActions(event, now);
    if (resolution.isWaiting) {
      return { value: undefined, change: null };
    }
    const isNewDesiredValue =
      this.#lastDesiredValue === NO_DESIRED_VALUE || resolution.value !== this.#lastDesiredValue;
    this.#lastDesiredValue = resolution.value;

    const desiredSource = `${resolution.automationIds.join()}:${resolution.conflict != null}`;
    const isMovingByItself = resolution.movesByItself && desiredSource === this.#lastDesiredSource;
    this.#lastDesiredSource = desiredSource;

    const timeoutEndsAt =
      this.#lastRunAt === null ? null : this.#lastRunAt + this.#automationTimeout * 1000;
    if (timeoutEndsAt !== null && nowTimestamp < timeoutEndsAt) {
      const isBlockedChange =
        isNewDesiredValue && !isMovingByItself && resolution.value !== this.#lastActionValue;
      return {
        value: undefined,
        change: isBlockedChange
          ? {
              value: resolution.value,
              automationIds: resolution.automationIds,
              outcome: "blocked",
              blockReason: resolution.conflict != null ? "conflict" : "timeout",
              timeoutRemainingSeconds: (timeoutEndsAt - nowTimestamp) / 1000,
            }
          : null,
      };
    }

    // The first event starts the timeout clock, so conflicts are rate-limited too.
    if (this.#lastRunAt === null) {
      this.#lastRunAt = nowTimestamp;
    }
    this.#triggeredBy = resolution.triggeredBy;
    this.#activeConflict = resolution.conflict;
    if (resolution.conflict != null) {
      this.#logConflict(resolution.conflict);
    }

    let change: OutputActionChange | null = null;
    if (
      resolution.value !== this.#lastActionValue ||
      (isNewDesiredValue && resolution.conflict != null)
    ) {
      change = {
        value: resolution.value,
        automationIds: resolution.automationIds,
        ...(resolution.conflict != null
          ? { outcome: "blocked", blockReason: "conflict" }
          : { outcome: "applied" }),
      };
    }
    if (resolution.value !== this.#lastActionValue) {
      this.#lastRunAt = nowTimestamp;
    }
    this.#lastActionValue = resolution.value;
    return { value: this.#lastActionValue, change };
  }

  /**
   * Resolves the value the automations triggered in `event` ask this output for. Conflicts are decided
   * on the requested levels, so PWM and non-PWM members of a group agree on them.
   */
  #resolveActions(event: AutomationsEvaluatedEvent, now: Date): OutputActionResolution {
    const triggeredActions: {
      value: number | undefined;
      precedence: OutputActionPrecedence;
      payload: IAutomationEventPayload;
      movesByItself: boolean;
    }[] = [];

    for (const action of this.#actionMap.values()) {
      const payload = event.payload.triggered.get(action.automationId);
      if (payload) {
        triggeredActions.push({
          value: action.valueAt(now, event.payload.eventTimes, event.payload.readSensor),
          precedence: action.precedence,
          payload,
          movesByItself: action.movesByItself,
        });
      }
    }

    if (triggeredActions.length === 0) {
      return {
        value: 0,
        triggeredBy: [],
        conflict: null,
        automationIds: [],
        movesByItself: false,
        isWaiting: false,
      };
    }

    let highestPriority = -Infinity;
    for (const action of triggeredActions) {
      highestPriority = Math.max(
        highestPriority,
        OUTPUT_ACTION_PRECEDENCE_PRIORITY[action.precedence],
      );
    }

    const highestPriorityActions = triggeredActions.filter(
      (action) => OUTPUT_ACTION_PRECEDENCE_PRIORITY[action.precedence] === highestPriority,
    );
    const triggeredBy = triggeredActions.map((action) => ({
      automationId: action.payload.automationId,
      automationName: action.payload.automationName,
    }));
    const automationIds = highestPriorityActions.map((action) => action.payload.automationId);

    const movesByItself = highestPriorityActions.some((action) => action.movesByItself);

    const values = highestPriorityActions.flatMap(({ value }) => value ?? []);
    if (values.length < highestPriorityActions.length) {
      return {
        value: undefined,
        triggeredBy,
        conflict: null,
        automationIds,
        movesByItself,
        isWaiting: true,
      };
    }

    const distinctValues = new Set(values);
    if (distinctValues.size > 1) {
      return {
        value: undefined,
        triggeredBy,
        automationIds,
        movesByItself,
        isWaiting: false,
        conflict: {
          precedence: highestPriorityActions[0]!.precedence,
          actions: highestPriorityActions.map((action, index) => ({
            automationId: action.payload.automationId,
            automationName: action.payload.automationName,
            value: values[index]!,
          })),
        },
      };
    }

    return {
      value: this.#toOutputValue(values[0]!),
      triggeredBy,
      conflict: null,
      automationIds,
      movesByItself,
      isWaiting: false,
    };
  }

  /** A non-PWM output is on at any level above 0, so moving between those levels is not a change. */
  #toOutputValue(level: number): number {
    if (this.#isPwm()) {
      return level;
    }
    return level > 0 ? 100 : 0;
  }

  #logConflict(conflict: OutputActionConflict): void {
    this.#logger.warn("Collision detected on output", {
      "sproot.output.id": this.#outputId,
      "sproot.automation.ids": conflict.actions.map((action) => action.automationId),
      "sproot.automation.names": conflict.actions.map((action) => action.automationName),
      "sproot.output.action.values": conflict.actions.map((action) => action.value),
      "sproot.output.action.precedence": conflict.precedence,
    });
  }

  /** Sends `value` to the output inside a span that records whether the change was applied. */
  async #applyRecordedChangeAsync(
    value: number | undefined,
    change: OutputActionChange,
  ): Promise<void> {
    await withSpanAsync(
      AUTOMATION_OUTPUT_ACTION_SPAN,
      {
        attributes: {
          "sproot.output.id": this.#outputId,
          "sproot.automation.ids": change.automationIds,
          ...(change.value !== undefined ? { "sproot.output.value": change.value } : {}),
          ...(change.timeoutRemainingSeconds !== undefined
            ? { "sproot.output.timeout_remaining_seconds": change.timeoutRemainingSeconds }
            : {}),
        },
      },
      async (span) => {
        const isActedOn = await this.#triggeredActionFunction(value);
        const { outcome, blockReason } =
          change.outcome === "applied" && !isActedOn
            ? { outcome: "blocked" as const, blockReason: "manual_control" as const }
            : change;
        span.setAttributes({
          [OUTCOME_ATTRIBUTE]: outcome,
          ...(blockReason !== undefined ? { [BLOCK_REASON_ATTRIBUTE]: blockReason } : {}),
        });
        recordOutputAction(this.#outputId, outcome, blockReason);
      },
    );
  }

  [Symbol.dispose](): void {
    this.#listenerCleanupFunction();
  }
}
