import { AutomationService } from "../AutomationService";
import { assert } from "chai";
import sinon from "sinon";
import { SensorList } from "../../sensors/list/SensorList";
import { OutputList } from "../../outputs/list/OutputList";
import winston from "winston";
import { MemoryEventBus } from "../../eventbus/MemoryEventBus";
import { Events } from "../../eventbus/events/Events";
import { AutomationsEvaluatedEvent } from "../../eventbus/events/automations/AutomationsEvaluatedEvent";
import { createConditionsRepositoryStub, DeepStubbed, notificationAction } from "../../test/stubs";
import type { IAutomationsRepository } from "../../database/repositories/automations/IAutomationsRepository";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import {
  AUTOMATION_EVALUATION_DURATION_METRIC,
  AUTOMATION_TRIGGERS_METRIC,
  AUTOMATIONS_TRIGGERED_METRIC,
} from "../../telemetry/Metrics";
import { InMemoryTelemetry } from "../../telemetry/test/InMemoryTelemetry";
import {
  AUTOMATION_CONDITION_EVENT,
  AUTOMATION_EVALUATION_SPAN,
  AUTOMATION_STATE_CHANGE_SPAN,
  eventHandlerSpanName,
} from "../../telemetry/Spans";
import { SpanStatusCode } from "@opentelemetry/api";

type StubbedAutomationsRepository = DeepStubbed<IAutomationsRepository>;

const createStubAutomationsRepository = (): StubbedAutomationsRepository => ({
  getAllAsync: sinon.stub(),
  getByIdAsync: sinon.stub(),
  addAsync: sinon.stub(),
  updateAsync: sinon.stub(),
  deleteAsync: sinon.stub(),
  conditions: createConditionsRepositoryStub(),
  actions: {
    output: {
      getAllAsync: sinon.stub(),
      getAsync: sinon.stub(),
      getOutputActionAsync: sinon.stub(),
      getActionsByOutputIdAsync: sinon.stub(),
      addAsync: sinon.stub(),
      updateAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
    },
    notification: {
      getAllAsync: sinon.stub(),
      getAsync: sinon.stub(),
      getNotificationActionByIdAsync: sinon.stub(),
      addAsync: sinon.stub(),
      updateAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
      getDataUnavailableNotifiedAtAsync: sinon.stub(),
      setDataUnavailableNotifiedAtAsync: sinon.stub(),
    },
  },
});

describe("AutomationService", () => {
  let mockLogger: winston.Logger;
  let eventBus: MemoryEventBus;

  const captureNextTriggeredEvent = async (
    action: () => Promise<void>,
  ): Promise<AutomationsEvaluatedEvent> => {
    const eventPromise = new Promise<AutomationsEvaluatedEvent>((resolve) => {
      const unsubscribe = eventBus.subscribe(Events.AUTOMATIONS_EVALUATED_EVENT, (event) => {
        unsubscribe();
        resolve(event);
      });
    });

    await action();
    return eventPromise;
  };

  before(() => {
    sinon.stub(winston, "createLogger").callsFake(
      () =>
        ({
          info: () => {},
          error: () => {},
          debug: () => {},
          warn: () => {},
          verbose: () => {},
          startTimer: () => ({ done: () => {} }) as winston.Profiler,
        }) as unknown as winston.Logger,
    );
    mockLogger = winston.createLogger();
  });

  beforeEach(() => {
    eventBus = new MemoryEventBus(mockLogger);
  });

  after(() => {
    sinon.restore();
  });

  describe("evaluateAllAutomationsAsync", () => {
    it("should emit event with enabled automation when conditions are met", async () => {
      const automations = createStubAutomationsRepository();
      automations.conditions.sensor.getAsync.resolves([]);
      automations.conditions.output.getAsync.resolves([]);
      automations.conditions.time.getAsync.resolves([
        {
          id: 1,
          automationId: 1,
          startTime: null,
          endTime: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
          groupType: "anyOf",
        },
      ]);
      automations.conditions.weekday.getAsync.resolves([]);
      automations.conditions.weekday.getAsync.resolves([]);
      automations.conditions.month.getAsync.resolves([]);
      automations.conditions.dateRange.getAsync.resolves([]);
      automations.getAllAsync.resolves([
        {
          id: 1,
          name: "Time Alert",
          operator: "or",
          enabled: true,
        },
      ]);

      const sensorListMock = sinon.createStubInstance(SensorList);
      const outputListMock = sinon.createStubInstance(OutputList);

      const service = await AutomationService.createInstanceAsync(
        automations,
        eventBus,
        sensorListMock,
        outputListMock,
        undefined,
        mockLogger,
      );

      const event = await captureNextTriggeredEvent(() =>
        service.evaluateAllAutomationsAsync(new Date()),
      );

      assert.equal(event.payload.triggered.size, 1);
      assert.isTrue(event.payload.triggered.has(1));

      const payload = event.payload.triggered.get(1);
      assert.equal(payload!.automationId, 1);
      assert.equal(payload!.automationName, "Time Alert");
      assert.equal(payload!.operator, "or");
      assert.isTrue(service.getAutomations()[0]?.isTriggered);
    });

    it("records each evaluation and counts an automation each time it becomes met", async () => {
      const telemetry = new InMemoryTelemetry();
      telemetry.register();
      try {
        const automations = createStubAutomationsRepository();
        automations.conditions.sensor.getAsync.resolves([]);
        automations.conditions.output.getAsync.resolves([]);
        automations.conditions.time.getAsync.resolves([
          {
            id: 1,
            automationId: 1,
            startTime: null,
            endTime: null,
            repeatInterval: null,
            repeatDuration: null,
            phaseAnchorType: null,
            phaseAnchorValue: null,
            groupType: "anyOf",
          },
        ]);
        automations.conditions.weekday.getAsync.resolves([]);
        automations.conditions.month.getAsync.resolves([]);
        automations.conditions.dateRange.getAsync.resolves([]);
        automations.getAllAsync.resolves([
          { id: 1, name: "Always", operator: "or", enabled: true },
        ]);
        const service = await AutomationService.createInstanceAsync(
          automations,
          eventBus,
          sinon.createStubInstance(SensorList),
          sinon.createStubInstance(OutputList),
          undefined,
          mockLogger,
        );

        await service.evaluateAllAutomationsAsync(new Date());
        await service.evaluateAllAutomationsAsync(new Date());
        service.getAutomations()[0]!.setTriggered(false);
        await service.evaluateAllAutomationsAsync(new Date());

        assert.deepEqual(
          await telemetry.getHistogramCountsAsync(AUTOMATION_EVALUATION_DURATION_METRIC),
          [{ count: 3 }],
        );
        assert.deepEqual(
          await telemetry.getSumValuesAsync(AUTOMATION_TRIGGERS_METRIC, "sproot.automation.id"),
          { "1": 2 },
        );
        assert.deepEqual(
          (await telemetry.getDataPointsAsync(AUTOMATIONS_TRIGGERED_METRIC)).map(
            (point) => point.value,
          ),
          [1],
        );
      } finally {
        await telemetry.unregisterAsync();
      }
    });

    it("should mark automations as not triggered when conditions are not met", async () => {
      const automations = createStubAutomationsRepository();
      automations.conditions.sensor.getAsync.resolves([]);
      automations.conditions.output.getAsync.resolves([]);
      automations.conditions.time.getAsync.resolves([]);
      automations.conditions.weekday.getAsync.resolves([]);
      automations.conditions.weekday.getAsync.resolves([]);
      automations.conditions.month.getAsync.resolves([]);
      automations.conditions.dateRange.getAsync.resolves([]);
      automations.getAllAsync.resolves([
        {
          id: 1,
          name: "Time Alert",
          operator: "or",
          enabled: true,
        },
      ]);

      const sensorListMock = sinon.createStubInstance(SensorList);
      const outputListMock = sinon.createStubInstance(OutputList);

      const service = await AutomationService.createInstanceAsync(
        automations,
        eventBus,
        sensorListMock,
        outputListMock,
        undefined,
        mockLogger,
      );

      await service.evaluateAllAutomationsAsync(new Date());

      assert.isFalse(service.getAutomations()[0]?.isTriggered);
    });

    it("should emit event with timestamp matching the input 'now' parameter", async () => {
      const automations = createStubAutomationsRepository();
      automations.conditions.sensor.getAsync.resolves([]);
      automations.conditions.output.getAsync.resolves([]);
      automations.conditions.time.getAsync.resolves([
        {
          id: 1,
          automationId: 1,
          startTime: null,
          endTime: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
          groupType: "anyOf",
        },
      ]);
      automations.conditions.weekday.getAsync.resolves([]);
      automations.conditions.weekday.getAsync.resolves([]);
      automations.conditions.month.getAsync.resolves([]);
      automations.conditions.dateRange.getAsync.resolves([]);

      automations.getAllAsync.resolves([
        {
          id: 1,
          name: "Test Automation",
          operator: "or",
          enabled: true,
        },
      ]);

      const sensorListMock = sinon.createStubInstance(SensorList);
      const outputListMock = sinon.createStubInstance(OutputList);
      const now = new Date("2024-01-15T10:30:00Z");

      const service = await AutomationService.createInstanceAsync(
        automations,
        eventBus,
        sensorListMock,
        outputListMock,
        undefined,
        mockLogger,
      );

      const event = await captureNextTriggeredEvent(() => service.evaluateAllAutomationsAsync(now));

      assert.equal(event.occurredAt.getTime(), now.getTime());
    });

    it("should emit single event with multiple automations with conditions met", async () => {
      const automations = createStubAutomationsRepository();
      automations.conditions.sensor.getAsync.resolves([]);
      automations.conditions.output.getAsync.resolves([]);
      automations.conditions.time.getAsync.resolves([
        {
          id: 1,
          automationId: 1,
          startTime: null,
          endTime: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
          groupType: "anyOf",
        },
        {
          id: 1,
          automationId: 3,
          startTime: null,
          endTime: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
          groupType: "anyOf",
        },
      ]);
      automations.conditions.weekday.getAsync.resolves([]);
      automations.conditions.weekday.getAsync.resolves([]);
      automations.conditions.month.getAsync.resolves([]);
      automations.conditions.dateRange.getAsync.resolves([]);
      automations.getAllAsync.resolves([
        {
          id: 1,
          name: "Automation 1",
          operator: "or",
          enabled: true,
        },
        {
          id: 2,
          name: "Automation 2",
          operator: "or",
          enabled: false,
        },
        {
          id: 3,
          name: "Automation 3",
          operator: "or",
          enabled: true,
        },
      ]);

      const sensorListMock = sinon.createStubInstance(SensorList);
      const outputListMock = sinon.createStubInstance(OutputList);
      const now = new Date();

      const service = await AutomationService.createInstanceAsync(
        automations,
        eventBus,
        sensorListMock,
        outputListMock,
        undefined,
        mockLogger,
      );

      const event = await captureNextTriggeredEvent(() => service.evaluateAllAutomationsAsync(now));

      assert.equal(event.payload.triggered.size, 2);
      assert.isTrue(event.payload.triggered.has(1));
      assert.isFalse(event.payload.triggered.has(2));
      assert.isTrue(event.payload.triggered.has(3));
      assert.sameMembers([...event.payload.evaluated.keys()], [1, 3]);
      assert.strictEqual(service.getLastEvaluation(1), event.payload.evaluated.get(1));
      assert.isUndefined(service.getLastEvaluation(2));
      assert.strictEqual(service.lastEvaluatedAt, now);
    });

    it("should emit (empty) event with disabled automation (conditions met)", async () => {
      const automations = createStubAutomationsRepository();
      automations.conditions.sensor.getAsync.resolves([]);
      automations.conditions.output.getAsync.resolves([]);
      automations.conditions.time.getAsync.resolves([
        {
          id: 1,
          automationId: 1,
          startTime: null,
          endTime: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
          groupType: "anyOf",
        },
      ]);
      automations.conditions.weekday.getAsync.resolves([]);
      automations.conditions.weekday.getAsync.resolves([]);
      automations.conditions.month.getAsync.resolves([]);
      automations.conditions.dateRange.getAsync.resolves([]);
      automations.getAllAsync.resolves([
        {
          id: 1,
          name: "Time Alert",
          operator: "or",
          enabled: false,
        },
      ]);

      const sensorListMock = sinon.createStubInstance(SensorList);
      const outputListMock = sinon.createStubInstance(OutputList);

      const service = await AutomationService.createInstanceAsync(
        automations,
        eventBus,
        sensorListMock,
        outputListMock,
        undefined,
        mockLogger,
      );

      const event = await captureNextTriggeredEvent(() =>
        service.evaluateAllAutomationsAsync(new Date()),
      );

      assert.isEmpty(event.payload.triggered);
      assert.equal(event.payload.evaluated.size, 0);
    });

    it("should emit (empty) event with enabled automation when no conditions are met", async () => {
      const automations = createStubAutomationsRepository();
      automations.conditions.sensor.getAsync.resolves([]);
      automations.conditions.output.getAsync.resolves([]);
      automations.conditions.time.getAsync.resolves([]);
      automations.conditions.weekday.getAsync.resolves([]);
      automations.conditions.weekday.getAsync.resolves([]);
      automations.conditions.month.getAsync.resolves([]);
      automations.conditions.dateRange.getAsync.resolves([]);

      automations.getAllAsync.resolves([
        {
          id: 1,
          name: "Test Automation",
          operator: "or",
          enabled: true,
        },
      ]);

      const sensorListMock = sinon.createStubInstance(SensorList);
      const outputListMock = sinon.createStubInstance(OutputList);
      const now = new Date();

      const service = await AutomationService.createInstanceAsync(
        automations,
        eventBus,
        sensorListMock,
        outputListMock,
        undefined,
        mockLogger,
      );

      const event = await captureNextTriggeredEvent(() => service.evaluateAllAutomationsAsync(now));

      // The automation has no conditions, so it should not trigger
      assert.isEmpty(event.payload.triggered);
      assert.sameMembers([...event.payload.evaluated.keys()], [1]);
    });

    it("should emit (empty)event when handling empty automation list", async () => {
      const automations = createStubAutomationsRepository();
      automations.getAllAsync.resolves([]);

      const sensorListMock = sinon.createStubInstance(SensorList);
      const outputListMock = sinon.createStubInstance(OutputList);
      const now = new Date();

      const service = await AutomationService.createInstanceAsync(
        automations,
        eventBus,
        sensorListMock,
        outputListMock,
        undefined,
        mockLogger,
      );

      const event = await captureNextTriggeredEvent(() => service.evaluateAllAutomationsAsync(now));

      assert.isEmpty(event.payload.triggered);
      assert.equal(event.payload.evaluated.size, 0);
    });
  });

  describe("evaluation telemetry", () => {
    let telemetry: InMemoryTelemetry;

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
    });

    afterEach(async () => {
      await telemetry.unregisterAsync();
    });

    const createServiceAsync = async (sensorList: SensorList) => {
      const automations = createStubAutomationsRepository();
      automations.conditions.sensor.getAsync.resolves([
        {
          id: 3,
          automationId: 1,
          groupType: "allOf",
          sensorId: 5,
          sensorName: "Bench",
          readingType: ReadingType.temperature,
          operator: "greater",
          comparisonValue: 25,
          comparisonLookback: null,
        },
      ]);
      automations.conditions.weekday.getAsync.resolves([
        { id: 4, automationId: 1, groupType: "anyOf", weekdays: 0b1111111 },
      ]);
      automations.conditions.month.getAsync.resolves([
        { id: 6, automationId: 1, groupType: "anyOf", months: 0 },
      ]);
      automations.getAllAsync.resolves([
        { id: 1, name: "Heat vent", operator: "and", enabled: true },
      ]);
      return AutomationService.createInstanceAsync(
        automations,
        eventBus,
        sensorList,
        sinon.createStubInstance(OutputList),
        undefined,
        mockLogger,
      );
    };

    const createSensorList = (temperature: () => string) => {
      const sensorList = sinon.createStubInstance(SensorList);
      sinon.stub(sensorList, "sensors").get(() => ({
        5: { lastReading: { [ReadingType.temperature]: temperature() } },
      }));
      return sensorList;
    };

    it("lets output actions read the sensors", async () => {
      const sensorList = sinon.createStubInstance(SensorList);
      const now = new Date();
      sinon.stub(sensorList, "sensors").get(() => ({
        5: { lastReading: { [ReadingType.temperature]: "30.5" }, lastReadingTime: now },
      }));
      const service = await createServiceAsync(sensorList);

      const { payload } = await captureNextTriggeredEvent(() =>
        service.evaluateAllAutomationsAsync(now),
      );
      assert.equal(payload.readSensor?.(5, ReadingType.temperature), 30.5);
      assert.isUndefined(payload.readSensor?.(6, ReadingType.temperature));
    });

    it("records the conditions of an automation when it becomes met and unmet", async () => {
      let temperature = "30";
      const service = await createServiceAsync(createSensorList(() => temperature));

      await service.evaluateAllAutomationsAsync(new Date());
      temperature = "20";
      await service.evaluateAllAutomationsAsync(new Date());

      const evaluations = await telemetry.getFinishedSpansAsync(AUTOMATION_EVALUATION_SPAN);
      assert.deepEqual(
        evaluations.map((span) => span.attributes),
        [1, 2].map(() => ({
          "sproot.automations.evaluated": 1,
          "sproot.automations.changed": 1,
          "sproot.automation.ids": [1],
        })),
      );
      const changes = await telemetry.getFinishedSpansAsync(AUTOMATION_STATE_CHANGE_SPAN);
      assert.deepEqual(
        changes.map((span) => span.attributes),
        [true, false].map((met) => ({
          "sproot.automation.id": 1,
          "sproot.automation.name": "Heat vent",
          "sproot.automation.operator": "and",
          "sproot.automation.met": met,
        })),
      );
      changes.forEach((span, index) =>
        assert.equal(span.parentSpanContext?.spanId, evaluations[index]!.spanContext().spanId),
      );

      const conditionEvents = (index: number) =>
        changes[index]!.events.filter((event) => event.name === AUTOMATION_CONDITION_EVENT).map(
          (event) => [
            event.attributes!["sproot.condition.kind"],
            event.attributes!["sproot.condition.group"],
            event.attributes!["sproot.condition.passed"],
          ],
        );
      assert.deepEqual(conditionEvents(0), [
        ["sensor", "allOf", true],
        ["weekday", "anyOf", true],
        ["month", "anyOf", false],
      ]);
      assert.deepEqual(conditionEvents(1)[0], ["sensor", "allOf", false]);
      assert.deepInclude(changes[0]!.events[0]!.attributes, {
        "sproot.sensor.id": 5,
        "sproot.condition.operator": "greater",
        "sproot.condition.comparison_value": 25,
        "sproot.condition.observed_value": 30,
      });
      assert.equal(changes[1]!.events[0]!.attributes!["sproot.condition.observed_value"], 20);
    });

    it("records nothing when no automation changes state", async () => {
      const service = await createServiceAsync(createSensorList(() => "30"));

      await service.evaluateAllAutomationsAsync(new Date());
      await service.evaluateAllAutomationsAsync(new Date());
      await service.evaluateAllAutomationsAsync(new Date());

      assert.lengthOf(await telemetry.getFinishedSpansAsync(AUTOMATION_EVALUATION_SPAN), 1);
      assert.lengthOf(await telemetry.getFinishedSpansAsync(AUTOMATION_STATE_CHANGE_SPAN), 1);
    });

    it("handles the triggered event inside the evaluation span", async () => {
      const service = await createServiceAsync(createSensorList(() => "30"));
      eventBus.subscribe(Events.AUTOMATIONS_EVALUATED_EVENT, () => {});

      await service.evaluateAllAutomationsAsync(new Date());

      const [evaluation] = await telemetry.getFinishedSpansAsync(AUTOMATION_EVALUATION_SPAN);
      const [handler] = await telemetry.getFinishedSpansAsync(
        eventHandlerSpanName(Events.AUTOMATIONS_EVALUATED_EVENT),
      );
      assert.equal(handler!.parentSpanContext?.spanId, evaluation!.spanContext().spanId);
    });

    it("marks the evaluation span failed when publishing the event throws", async () => {
      const service = await createServiceAsync(createSensorList(() => "30"));
      sinon.stub(eventBus, "publishAsync").rejects(new Error("bus down"));

      let error: unknown;
      try {
        await service.evaluateAllAutomationsAsync(new Date());
      } catch (caught) {
        error = caught;
      }

      assert.instanceOf(error, Error);
      const [evaluation] = await telemetry.getFinishedSpansAsync(AUTOMATION_EVALUATION_SPAN);
      assert.equal(evaluation!.status.code, SpanStatusCode.ERROR);
    });
  });

  describe("targeted automation reloads", () => {
    it("reloads only the affected automation after adding a sensor condition", async () => {
      const automations = createStubAutomationsRepository();
      automations.getAllAsync.resolves([
        { id: 1, name: "Automation 1", operator: "or", enabled: true },
        { id: 2, name: "Automation 2", operator: "or", enabled: true },
      ]);
      automations.getByIdAsync
        .withArgs(1)
        .resolves([{ id: 1, name: "Automation 1", operator: "or", enabled: true }]);
      automations.conditions.sensor.addAsync.resolves(10);

      const sensorListMock = sinon.createStubInstance(SensorList);
      const outputListMock = sinon.createStubInstance(OutputList);

      const service = await AutomationService.createInstanceAsync(
        automations,
        eventBus,
        sensorListMock,
        outputListMock,
        undefined,
        mockLogger,
      );

      await service.addSensorConditionAsync(
        1,
        "allOf",
        "greater",
        10,
        5,
        2,
        ReadingType.temperature,
      );

      assert.isTrue(automations.getAllAsync.calledOnce);
      assert.isTrue(automations.getByIdAsync.calledOnceWith(1));
      assert.equal(service.getAutomations().length, 2);
    });

    for (const { name, enabled, isTriggered } of [
      { name: "keeps the hold time of an output condition", enabled: true, isTriggered: false },
      { name: "reads the hold time again after being disabled", enabled: false, isTriggered: true },
    ]) {
      it(name, async () => {
        const row = { id: 1, name: "Pump", operator: "or" as const, enabled };
        const automations = createStubAutomationsRepository();
        automations.getAllAsync.resolves([{ ...row, enabled: true }]);
        automations.getByIdAsync.resolves([row]);
        automations.conditions.output.getAsync.resolves([
          {
            id: 1,
            automationId: 1,
            groupType: "allOf",
            outputId: 1,
            outputName: "Pump",
            metric: "watts",
            operator: "less",
            comparisonValue: 5,
            comparisonLookback: 2,
          },
        ]);
        const latestWatts = { watts: 0, readAt: new Date(), isSettled: false };
        const service = await AutomationService.createInstanceAsync(
          automations,
          eventBus,
          sinon.createStubInstance(SensorList),
          { outputs: { 1: { latestWatts } }, isReplacing: () => false } as unknown as OutputList,
          undefined,
          mockLogger,
        );
        await service.evaluateAllAutomationsAsync(new Date());

        await service.updateAutomationAsync(1, "Pump", "or", enabled);
        latestWatts.isSettled = true;
        automations.getByIdAsync.resolves([{ ...row, enabled: true }]);
        await service.updateAutomationAsync(1, "Pump check", "or", true);

        assert.equal(service.getAutomations()[0]!.isTriggered, isTriggered);
      });
    }
  });

  describe("notification actions", () => {
    const createServiceAsync = async (automations: StubbedAutomationsRepository) => {
      automations.getAllAsync.resolves([]);
      return AutomationService.createInstanceAsync(
        automations,
        eventBus,
        sinon.createStubInstance(SensorList),
        sinon.createStubInstance(OutputList),
        undefined,
        mockLogger,
      );
    };

    it("adds an action with its settings and announces it", async () => {
      const automations = createStubAutomationsRepository();
      const service = await createServiceAsync(automations);
      const action = notificationAction({ id: 4, automationId: 1, triggerDelaySeconds: 30 });
      automations.actions.notification.addAsync.resolves(4);
      automations.actions.notification.getNotificationActionByIdAsync.resolves([action]);
      const added = sinon.stub();
      eventBus.subscribe(Events.NOTIFICATION_ACTION_ADDED_EVENT, added);

      const id = await service.addNotificationActionAsync(1, {
        subject: "Subject",
        content: "Content",
        triggerDelaySeconds: 30,
      });

      assert.equal(id, 4);
      assert.deepEqual(automations.actions.notification.addAsync.firstCall.args, [
        1,
        { subject: "Subject", content: "Content", triggerDelaySeconds: 30 },
      ]);
      assert.deepEqual(added.firstCall.args[0].payload, { action });
    });

    it("updates an action and announces the stored result", async () => {
      const automations = createStubAutomationsRepository();
      const service = await createServiceAsync(automations);
      const action = notificationAction({ id: 4, automationId: 1, cooldownSeconds: 0 });
      automations.actions.notification.updateAsync.resolves(1);
      automations.actions.notification.getNotificationActionByIdAsync.resolves([action]);
      const updated = sinon.stub();
      eventBus.subscribe(Events.NOTIFICATION_ACTION_UPDATED_EVENT, updated);

      assert.isTrue(await service.updateNotificationActionAsync(4, { cooldownSeconds: 0 }));
      assert.deepEqual(automations.actions.notification.updateAsync.firstCall.args, [
        4,
        { cooldownSeconds: 0 },
      ]);
      assert.deepEqual(updated.firstCall.args[0].payload, { action });
    });

    it("reports a missing action without announcing anything", async () => {
      const automations = createStubAutomationsRepository();
      const service = await createServiceAsync(automations);
      automations.actions.notification.updateAsync.resolves(0);
      const updated = sinon.stub();
      eventBus.subscribe(Events.NOTIFICATION_ACTION_UPDATED_EVENT, updated);

      assert.isFalse(await service.updateNotificationActionAsync(99, { subject: "New" }));
      assert.isTrue(updated.notCalled);
    });
  });
});
