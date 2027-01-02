import { IAutomationEventPayload } from "@sproot/common/automation/IAutomationEventPayload";
import { Automation } from "./Automation";
import { OutputList } from "../outputs/list/OutputList";
import { AutomationOperator } from "@sproot/common/automation/IAutomation";
import {
  ConditionGroupType,
  ConditionOperator,
  OutputConditionMetric,
} from "@sproot/common/automation/ConditionTypes";
import { TimeCondition } from "./conditions/TimeCondition";
import { SensorCondition } from "./conditions/SensorCondition";
import { OutputCondition } from "./conditions/OutputCondition";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { WeekdayCondition } from "./conditions/WeekdayCondition";
import { MonthCondition } from "./conditions/MonthCondition";
import { DateRangeCondition } from "./conditions/DateRangeCondition";
import { SensorList } from "../sensors/list/SensorList";
import winston from "winston";
import { IEventBus } from "../eventbus/IEventBus";
import { AutomationsEvaluatedEvent } from "../eventbus/events/automations/AutomationsEvaluatedEvent";
import {
  NotificationActionDeletedEvent,
  NotificationActionAddedEvent,
  NotificationActionUpdatedEvent,
} from "../eventbus/events/actions/NotificationActionEvents";
import type { NotificationActionConfiguration } from "../database/repositories/automations/actions/INotificationActionsRepository";
import {
  OutputActionDeletedEvent,
  OutputActionAddedEvent,
} from "../eventbus/events/actions/OutputActionEvents";
import {
  NamedOutputActionConfiguration,
  OutputActionConfiguration,
} from "./outputs/OutputActionConfiguration";
import type { IAutomationsRepository } from "../database/repositories/automations/IAutomationsRepository";
import { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";
import { OutputCurve } from "@sproot/common/automation/OutputCurve";
import { OutputRange } from "@sproot/common/automation/OutputRange";
import { OutputVariation } from "@sproot/common/automation/OutputVariation";
import { TimeConditionPhaseAnchorType } from "@sproot/common/automation/ITimeCondition";
import { TimeExpressionResolver } from "./conditions/TimeExpressionResolver";
import { recordAutomationEvaluation, startDurationTimer } from "../telemetry/Metrics";
import { AutomationStateChange, withAutomationStateChangesAsync } from "./AutomationTelemetry";
import { epochMilliseconds } from "../telemetry/Spans";
import { SensorReadings } from "./SensorReadings";

/**
 * Holds the automations, evaluates the enabled ones and publishes the results. Changes to
 * automations, their conditions and their actions are saved through it.
 */
class AutomationService {
  #automations: Map<number, Automation>; // Key: automationId
  #lastEvaluated: ReadonlyMap<number, IAutomationEventPayload> = new Map();
  #lastEvaluatedAt: Date | null = null;
  #automationsRepository: IAutomationsRepository;
  #eventBus: IEventBus;
  #logger: winston.Logger;
  #timeExpressionResolver: TimeExpressionResolver;
  #sensorList: SensorList;
  #outputList: OutputList;
  #sensorReadings: SensorReadings;

  static async createInstanceAsync(
    automationsRepository: IAutomationsRepository,
    eventBus: IEventBus,
    sensorList: SensorList,
    outputList: OutputList,
    timeExpressionResolver: TimeExpressionResolver = TimeExpressionResolver.createNoop(),
    logger: winston.Logger,
  ): Promise<AutomationService> {
    const service = new AutomationService(
      automationsRepository,
      eventBus,
      sensorList,
      outputList,
      timeExpressionResolver,
      logger,
    );
    await service.loadAllAutomationsAsync();
    return service;
  }

  private constructor(
    automationsRepository: IAutomationsRepository,
    eventBus: IEventBus,
    sensorList: SensorList,
    outputList: OutputList,
    timeExpressionResolver: TimeExpressionResolver = TimeExpressionResolver.createNoop(),
    logger: winston.Logger,
  ) {
    this.#automationsRepository = automationsRepository;
    this.#eventBus = eventBus;
    this.#automations = new Map();
    this.#logger = logger;
    this.#timeExpressionResolver = timeExpressionResolver;
    this.#sensorList = sensorList;
    this.#outputList = outputList;
    this.#sensorReadings = new SensorReadings(sensorList, logger);
  }

  get timeExpressionResolver(): TimeExpressionResolver {
    return this.#timeExpressionResolver;
  }

  /** The latest evaluation of an enabled automation, or undefined before its first. */
  getLastEvaluation(automationId: number): IAutomationEventPayload | undefined {
    return this.#lastEvaluated.get(automationId);
  }

  /** When automations were last evaluated, or null before the first evaluation. */
  get lastEvaluatedAt(): Date | null {
    return this.#lastEvaluatedAt;
  }

  getAutomations(): Automation[] {
    return Array.from(this.#automations.values());
  }

  async loadAllAutomationsAsync(): Promise<void> {
    try {
      const previousAutomations = this.#automations;
      const rawAutomations = await this.#automationsRepository.getAllAsync();
      this.#automations = new Map();

      const promises = rawAutomations.map(async (automation) => {
        const automationInstance = await Automation.createInstanceAsync(
          automation.id,
          automation.name,
          automation.operator,
          automation.enabled,
          this.#automationsRepository.conditions,
          this.#timeExpressionResolver,
        );

        const previousAutomation = previousAutomations.get(automation.id);
        if (previousAutomation != null) {
          automationInstance.setTriggered(previousAutomation.isTriggered);
        }

        return [automation.id, automationInstance] as [number, Automation];
      });

      const automationEntries = await Promise.all(promises);
      this.#automations = new Map(automationEntries);
    } catch (error) {
      this.#logger.error("Error loading automations from database", { err: error });
    }
  }

  async #reloadAutomationAsync(automationId: number): Promise<void> {
    const automationRecord = (await this.#automationsRepository.getByIdAsync(automationId))[0];
    if (automationRecord == null) {
      this.#automations.delete(automationId);
      return;
    }

    const previousAutomation = this.#automations.get(automationId);
    const nextAutomation = await Automation.createInstanceAsync(
      automationRecord.id,
      automationRecord.name,
      automationRecord.operator,
      automationRecord.enabled,
      this.#automationsRepository.conditions,
      this.#timeExpressionResolver,
    );

    if (previousAutomation != null) {
      nextAutomation.setTriggered(previousAutomation.isTriggered);
      if (previousAutomation.enabled) {
        nextAutomation.conditions.continueFrom(previousAutomation.conditions);
      }
    }

    this.#automations.set(automationId, nextAutomation);
  }

  /**
   * Evaluates the enabled automations and publishes one event for the pass, even when none is
   * triggered.
   */
  async evaluateAllAutomationsAsync(now: Date): Promise<void> {
    const triggeredAutomations: Array<{
      automation: Automation;
      payload: IAutomationEventPayload;
    }> = [];

    const startTime = epochMilliseconds();
    const elapsedSeconds = startDurationTimer();
    const newlyTriggeredIds: number[] = [];
    const stateChanges: AutomationStateChange[] = [];
    const evaluated = new Map<number, IAutomationEventPayload>();
    for (const [_automationId, automation] of this.#automations.entries()) {
      if (!automation.enabled) continue;

      const wasTriggered = automation.isTriggered;
      const automationStartTime = epochMilliseconds();
      const result = await automation.evaluate(this.#sensorList, this.#outputList, now);
      if (result.result !== wasTriggered) {
        stateChanges.push({
          automation,
          conditions: result.conditions,
          startTime: automationStartTime,
          endTime: epochMilliseconds(),
        });
      }
      const payload: IAutomationEventPayload = {
        automationId: automation.id,
        automationName: automation.name,
        operator: automation.operator,
        conditions: result.conditions,
      };
      evaluated.set(automation.id, payload);
      if (result.result) {
        if (!wasTriggered) {
          newlyTriggeredIds.push(automation.id);
        }
        triggeredAutomations.push({ automation, payload });
      }
    }

    this.#lastEvaluated = evaluated;
    this.#lastEvaluatedAt = now;
    recordAutomationEvaluation(elapsedSeconds(), triggeredAutomations.length, newlyTriggeredIds);

    const triggeredAutomationsMap = new Map(
      triggeredAutomations.map((e) => [e.automation.id, e.payload]),
    );
    const publishAsync = () =>
      this.#eventBus.publishAsync(
        new AutomationsEvaluatedEvent(
          {
            triggered: triggeredAutomationsMap,
            evaluated,
            eventTimes: this.#timeExpressionResolver.getEventTimes(now),
            readSensor: (sensorId, readingType) =>
              this.#sensorReadings.read(sensorId, readingType, now),
          },
          now,
        ),
      );

    if (stateChanges.length === 0) {
      await publishAsync();
      return;
    }
    await withAutomationStateChangesAsync(startTime, evaluated.size, stateChanges, publishAsync);
  }

  async addAutomationAsync(name: string, operator: AutomationOperator): Promise<number> {
    const resultId = await this.#automationsRepository.addAsync(name, operator);
    await this.#postAutomationChangeFunctionAsync(resultId);
    return resultId;
  }

  async deleteAutomationAsync(id: number) {
    await this.#automationsRepository.deleteAsync(id);
    await this.#postAutomationChangeFunctionAsync(id, true);
  }

  async updateAutomationAsync(
    id: number,
    name: string,
    operator: AutomationOperator,
    enabled: boolean,
  ) {
    await this.#automationsRepository.updateAsync(name, operator, id, enabled);
    await this.#postAutomationChangeFunctionAsync(id);
  }

  async addSensorConditionAsync(
    automationId: number,
    type: ConditionGroupType,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number | null,
    sensorId: number,
    readingType: ReadingType,
  ): Promise<number> {
    const resultId = await this.#automationsRepository.conditions.sensor.addAsync(
      automationId,
      type,
      operator,
      comparisonValue,
      comparisonLookback,
      sensorId,
      readingType,
    );
    await this.#postAutomationChangeFunctionAsync(automationId);
    return resultId;
  }

  async addOutputConditionAsync(
    automationId: number,
    type: ConditionGroupType,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number | null,
    outputId: number,
    metric: OutputConditionMetric,
  ): Promise<number> {
    const resultId = await this.#automationsRepository.conditions.output.addAsync(
      automationId,
      type,
      operator,
      comparisonValue,
      comparisonLookback,
      outputId,
      metric,
    );
    await this.#postAutomationChangeFunctionAsync(automationId);
    return resultId;
  }

  async addTimeConditionAsync(
    automationId: number,
    type: ConditionGroupType,
    startTime: string | null | undefined,
    startOffsetSeconds: number | null | undefined,
    endTime: string | null | undefined,
    endOffsetSeconds: number | null | undefined,
    repeatInterval: number | null | undefined,
    repeatDuration: number | null | undefined,
    phaseAnchorType: TimeConditionPhaseAnchorType | null | undefined,
    phaseAnchorValue: string | null | undefined,
  ): Promise<number> {
    const resultId = await this.#automationsRepository.conditions.time.addAsync(
      automationId,
      type,
      startTime,
      startOffsetSeconds,
      endTime,
      endOffsetSeconds,
      repeatInterval,
      repeatDuration,
      phaseAnchorType,
      phaseAnchorValue,
    );
    await this.#postAutomationChangeFunctionAsync(automationId);
    return resultId;
  }

  async addWeekdayConditionAsync(
    automationId: number,
    type: ConditionGroupType,
    weekdays: number,
  ): Promise<number> {
    const resultId = await this.#automationsRepository.conditions.weekday.addAsync(
      automationId,
      type,
      weekdays,
    );
    await this.#postAutomationChangeFunctionAsync(automationId);
    return resultId;
  }

  async addMonthConditionAsync(
    automationId: number,
    type: ConditionGroupType,
    months: number,
  ): Promise<number> {
    const resultId = await this.#automationsRepository.conditions.month.addAsync(
      automationId,
      type,
      months,
    );
    await this.#postAutomationChangeFunctionAsync(automationId);
    return resultId;
  }

  async addDateRangeConditionAsync(
    automationId: number,
    type: ConditionGroupType,
    startMonth: number,
    startDate: number,
    endMonth: number,
    endDate: number,
  ): Promise<number> {
    const resultId = await this.#automationsRepository.conditions.dateRange.addAsync(
      automationId,
      type,
      startMonth,
      startDate,
      endMonth,
      endDate,
    );
    await this.#postAutomationChangeFunctionAsync(automationId);
    return resultId;
  }

  async updateConditionAsync(
    automationId: number,
    condition:
      | OutputCondition
      | SensorCondition
      | TimeCondition
      | WeekdayCondition
      | MonthCondition
      | DateRangeCondition,
  ) {
    if (condition instanceof SensorCondition) {
      await this.#automationsRepository.conditions.sensor.updateAsync(automationId, condition);
    } else if (condition instanceof OutputCondition) {
      await this.#automationsRepository.conditions.output.updateAsync(automationId, condition);
    } else if (condition instanceof TimeCondition) {
      await this.#automationsRepository.conditions.time.updateAsync(automationId, condition);
    } else if (condition instanceof WeekdayCondition) {
      await this.#automationsRepository.conditions.weekday.updateAsync(automationId, condition);
    } else if (condition instanceof MonthCondition) {
      await this.#automationsRepository.conditions.month.updateAsync(automationId, condition);
    } else if (condition instanceof DateRangeCondition) {
      await this.#automationsRepository.conditions.dateRange.updateAsync(automationId, condition);
    } else {
      return;
    }
    await this.#postAutomationChangeFunctionAsync(automationId);
  }

  async deleteSensorConditionAsync(automationId: number, id: number) {
    await this.#automationsRepository.conditions.sensor.deleteAsync(id);
    await this.#postAutomationChangeFunctionAsync(automationId);
  }

  async deleteOutputConditionAsync(automationId: number, id: number) {
    await this.#automationsRepository.conditions.output.deleteAsync(id);
    await this.#postAutomationChangeFunctionAsync(automationId);
  }

  async deleteTimeConditionAsync(automationId: number, id: number) {
    await this.#automationsRepository.conditions.time.deleteAsync(id);
    await this.#postAutomationChangeFunctionAsync(automationId);
  }

  async deleteWeekdayConditionAsync(automationId: number, id: number) {
    await this.#automationsRepository.conditions.weekday.deleteAsync(id);
    await this.#postAutomationChangeFunctionAsync(automationId);
  }

  async deleteMonthConditionAsync(automationId: number, id: number) {
    await this.#automationsRepository.conditions.month.deleteAsync(id);
    await this.#postAutomationChangeFunctionAsync(automationId);
  }

  async deleteDateRangeConditionAsync(automationId: number, id: number) {
    await this.#automationsRepository.conditions.dateRange.deleteAsync(id);
    await this.#postAutomationChangeFunctionAsync(automationId);
  }

  async addNotificationActionAsync(
    automationId: number,
    configuration: Pick<NotificationActionConfiguration, "subject" | "content"> &
      Partial<NotificationActionConfiguration>,
  ): Promise<number> {
    const result = await this.#automationsRepository.actions.notification.addAsync(
      automationId,
      configuration,
    );
    const action = (
      await this.#automationsRepository.actions.notification.getNotificationActionByIdAsync(result)
    )[0];
    if (action != null) {
      await this.#eventBus.publishAsync(new NotificationActionAddedEvent({ action }));
    }
    return result;
  }

  /** Returns false when the action does not exist. */
  async updateNotificationActionAsync(
    notificationActionId: number,
    changes: Partial<NotificationActionConfiguration>,
  ): Promise<boolean> {
    const changed = await this.#automationsRepository.actions.notification.updateAsync(
      notificationActionId,
      changes,
    );
    if (changed === 0) {
      return false;
    }
    const action = (
      await this.#automationsRepository.actions.notification.getNotificationActionByIdAsync(
        notificationActionId,
      )
    )[0];
    if (action != null) {
      await this.#eventBus.publishAsync(new NotificationActionUpdatedEvent({ action }));
    }
    return true;
  }

  async deleteNotificationActionAsync(notificationActionId: number) {
    const action = (
      await this.#automationsRepository.actions.notification.getNotificationActionByIdAsync(
        notificationActionId,
      )
    )[0];
    await this.#automationsRepository.actions.notification.deleteAsync(notificationActionId);
    if (action != null) {
      await this.#eventBus.publishAsync(
        new NotificationActionDeletedEvent({
          actionId: action.id,
          automationId: action.automationId,
        }),
      );
    }
  }

  async addOutputActionAsync(
    automationId: number,
    outputId: number,
    value: number | null,
    precedence: OutputActionPrecedence,
    curve: OutputCurve | null = null,
    range: OutputRange | null = null,
    variation: OutputVariation | null = null,
  ): Promise<number> {
    const result = await this.#automationsRepository.actions.output.addAsync(
      automationId,
      outputId,
      value,
      precedence,
      curve,
      range,
      variation,
    );
    const action = (
      await this.#automationsRepository.actions.output.getOutputActionAsync(result)
    )[0];
    if (action != null) {
      await this.#eventBus.publishAsync(new OutputActionAddedEvent({ action }));
    }
    return result;
  }

  /** Returns the updated action, or null when it does not exist. */
  async updateOutputActionAsync(
    outputActionId: number,
    changes: Partial<
      Pick<OutputActionConfiguration, "value" | "curve" | "range" | "variation" | "precedence">
    >,
  ): Promise<NamedOutputActionConfiguration | null> {
    const repository = this.#automationsRepository.actions.output;
    const existing = (await repository.getOutputActionAsync(outputActionId))[0];
    if (existing == null) {
      return null;
    }
    const action = { ...existing, ...changes };
    await repository.updateAsync(action.automationId, action);
    await this.#eventBus.publishAsync(new OutputActionAddedEvent({ action }));
    return action;
  }

  async deleteOutputActionAsync(outputActionId: number) {
    const action = (
      await this.#automationsRepository.actions.output.getOutputActionAsync(outputActionId)
    )[0];
    await this.#automationsRepository.actions.output.deleteAsync(outputActionId);
    if (action != null) {
      await this.#eventBus.publishAsync(
        new OutputActionDeletedEvent({
          actionId: action.id,
          automationId: action.automationId,
          outputId: action.outputId,
        }),
      );
    }
  }

  async #postAutomationChangeFunctionAsync(
    automationId: number,
    wasDeleted: boolean = false,
  ): Promise<void> {
    if (wasDeleted) {
      this.#automations.delete(automationId);
    } else {
      await this.#reloadAutomationAsync(automationId);
    }

    await this.evaluateAllAutomationsAsync(new Date());
  }
}

export { AutomationService };
