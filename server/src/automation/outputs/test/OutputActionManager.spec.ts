import type { SensorReadingLookup } from "../../SensorReadings";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { MockSprootDB, triggeredPayload } from "../../../test/stubs";
import { OutputActionFunction, OutputActionManager } from "../OutputActionManager";
import { OutputAction } from "../OutputAction";
import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { MemoryEventBus } from "../../../eventbus/MemoryEventBus";
import { AutomationsEvaluatedEvent } from "../../../eventbus/events/automations/AutomationsEvaluatedEvent";
import { IAutomationEventPayload } from "@sproot/automation/IAutomationEventPayload";
import { OutputActionAddedEvent } from "../../../eventbus/events/actions/OutputActionEvents";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import { InMemoryTelemetry } from "../../../telemetry/test/InMemoryTelemetry";
import { AUTOMATION_OUTPUT_ACTION_SPAN } from "../../../telemetry/Spans";
import { AUTOMATION_OUTPUT_ACTIONS_METRIC } from "../../../telemetry/Metrics";
import { OutputCurve } from "@sproot/common/automation/OutputCurve";
import type { EventTimes } from "@sproot/common/automation/TimeConditionTimePoints";
import { SDBOutputAction } from "@sproot/common/database/SDBOutputAction";
import { IOutputActionsRepository } from "../../../database/repositories/automations/actions/IOutputActionsRepository";

const mockOutputActionsRepo: IOutputActionsRepository = {
  getAsync: async () => [],
  addAsync: async () => 0,
  updateAsync: async () => {},
  deleteAsync: async () => {},
  getAllAsync: async () => [],
  getOutputActionAsync: async () => [],
  getActionsByOutputIdAsync: async () => [],
};

const createStubSprootDB = () => {
  const outputActionsRepo = mockOutputActionsRepo;
  outputActionsRepo.getActionsByOutputIdAsync = sinon.stub();
  const sprootDB = {
    automations: {
      actions: {
        output: outputActionsRepo,
      },
    },
  } as unknown as MockSprootDB;
  return sprootDB;
};

describe("OutputActionManager.ts tests", () => {
  let mockLogger: winston.Logger;

  const publishAutomationEventAsync = async (
    eventBus: MemoryEventBus,
    triggeredAutomations: Map<number, IAutomationEventPayload>,
    occurredAt = new Date(),
    eventTimes: EventTimes = {},
    readSensor?: SensorReadingLookup,
  ) => {
    await eventBus.publishAsync(
      new AutomationsEvaluatedEvent(
        {
          ...triggeredPayload(triggeredAutomations),
          eventTimes,
          ...(readSensor ? { readSensor } : {}),
        },
        occurredAt,
      ),
    );
    await new Promise((resolve) => setImmediate(resolve));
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

  after(() => {
    sinon.restore();
  });

  describe("handleAutomationEvent", () => {
    it("should return the action value with a single automation trigger", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 75,
          precedence: "Normal",
        },
      ]);

      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60, // 60 second timeout
      );

      // Create event with triggered automation
      const triggeredAutomations = new Map<number, IAutomationEventPayload>();
      triggeredAutomations.set(1, {
        automationId: 1,
        automationName: "testAutomation",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });

      await publishAutomationEventAsync(eventBus, triggeredAutomations);

      assert.equal(manager.lastResult, 75);
    });

    it("should return 0 (off) when no automations trigger", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 75,
          precedence: "Normal",
        },
      ]);
      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60,
      );

      // Create event with no triggered automations
      await publishAutomationEventAsync(eventBus, new Map());

      assert.equal(manager.lastResult, 0);
    });

    it("should do nothing when highest-precedence actions conflict", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);

      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 50,
          precedence: "High",
        },
        {
          id: 2,
          automationId: 2,
          outputId: 1,
          value: 75,
          precedence: "High",
        },
      ]);

      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60,
      );

      // Create event with both automations triggered
      const triggeredAutomations = new Map<number, IAutomationEventPayload>();
      triggeredAutomations.set(1, {
        automationId: 1,
        automationName: "automation1",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });
      triggeredAutomations.set(2, {
        automationId: 2,
        automationName: "automation2",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });

      const warn = sinon.spy(mockLogger, "warn") as unknown as sinon.SinonSpy;
      try {
        await publishAutomationEventAsync(eventBus, triggeredAutomations);
      } finally {
        warn.restore();
      }

      assert.isUndefined(manager.lastResult);
      assert.deepEqual(manager.activeConflict, {
        precedence: "High",
        actions: [
          { automationId: 1, automationName: "automation1", value: 50 },
          { automationId: 2, automationName: "automation2", value: 75 },
        ],
      });
      assert.isTrue(
        warn.calledWith("Collision detected on output", {
          "sproot.output.id": 1,
          "sproot.automation.ids": [1, 2],
          "sproot.automation.names": ["automation1", "automation2"],
          "sproot.output.action.values": [50, 75],
          "sproot.output.action.precedence": "High",
        }),
      );
    });

    it("should ignore lower-precedence disagreements when higher-precedence actions agree", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 50,
          precedence: "Normal",
        },
        {
          id: 2,
          automationId: 2,
          outputId: 1,
          value: 75,
          precedence: "Normal",
        },
        {
          id: 3,
          automationId: 3,
          outputId: 1,
          value: 50,
          precedence: "Emergency",
        },
        {
          id: 4,
          automationId: 4,
          outputId: 1,
          value: 50,
          precedence: "Emergency",
        },
      ]);
      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60,
      );

      const triggeredAutomations = new Map<number, IAutomationEventPayload>();
      triggeredAutomations.set(1, {
        automationId: 1,
        automationName: "automation1",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });
      triggeredAutomations.set(2, {
        automationId: 2,
        automationName: "automation2",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });
      triggeredAutomations.set(3, {
        automationId: 3,
        automationName: "automation3",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });
      triggeredAutomations.set(4, {
        automationId: 4,
        automationName: "automation4",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });

      await publishAutomationEventAsync(eventBus, triggeredAutomations);

      assert.equal(manager.lastResult, 50);
      assert.isNull(manager.activeConflict);
    });

    it("should return value when multiple automations trigger with same highest-precedence value", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 50,
          precedence: "High",
        },
        {
          id: 2,
          automationId: 2,
          outputId: 1,
          value: 50,
          precedence: "High",
        },
      ]);
      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60,
      );

      const triggeredAutomations = new Map<number, IAutomationEventPayload>();
      triggeredAutomations.set(1, {
        automationId: 1,
        automationName: "automation1",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });
      triggeredAutomations.set(2, {
        automationId: 2,
        automationName: "automation2",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });

      await publishAutomationEventAsync(eventBus, triggeredAutomations);

      assert.equal(manager.lastResult, 50);
    });

    it("should block events within timeout window and preserve lastResult", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 75,
          precedence: "Normal",
        },
      ]);
      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60, // 60 second timeout
      );

      const triggeredAutomations = new Map<number, IAutomationEventPayload>();
      triggeredAutomations.set(1, {
        automationId: 1,
        automationName: "testAutomation",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });

      // First call should succeed
      await publishAutomationEventAsync(
        eventBus,
        triggeredAutomations,
        new Date("2026-05-10T10:00:00Z"),
      );
      assert.equal(manager.lastResult, 75);

      // Second call immediately should be blocked by timeout; lastResult preserves the last value
      await publishAutomationEventAsync(
        eventBus,
        triggeredAutomations,
        new Date("2026-05-10T10:00:30Z"),
      );
      assert.equal(manager.lastResult, 75);
    });

    it("should not reset timeout when same value is resolved", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 75,
          precedence: "Normal",
        },
      ]);
      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60, // 60 second timeout
      );

      const triggeredAutomations = new Map<number, IAutomationEventPayload>();
      triggeredAutomations.set(1, {
        automationId: 1,
        automationName: "testAutomation",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });

      // First call at T+0 — should succeed, #lastRunAt = T+0
      await publishAutomationEventAsync(
        eventBus,
        triggeredAutomations,
        new Date("2026-05-10T10:00:00Z"),
      );
      assert.equal(manager.lastResult, 75);

      // Second call at T+61 — timeout window passed, same value resolved.
      // Fix: #lastRunAt stays T+0 (value unchanged), so T+62 passes the timeout.
      await publishAutomationEventAsync(
        eventBus,
        triggeredAutomations,
        new Date("2026-05-10T10:01:01Z"),
      );
      assert.equal(manager.lastResult, 75);

      // Third call at T+62 — #lastRunAt still T+0, T+62 >= T+0+60s passes through.
      await publishAutomationEventAsync(
        eventBus,
        triggeredAutomations,
        new Date("2026-05-10T10:01:02Z"),
      );
      assert.equal(manager.lastResult, 75);
    });

    it("should reset timeout when value changes from 75 to 0 (no automations trigger)", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 75,
          precedence: "Normal",
        },
      ]);
      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60,
      );

      // First call with automation triggered — sets value to 75
      const triggeredAutomations = new Map<number, IAutomationEventPayload>();
      triggeredAutomations.set(1, {
        automationId: 1,
        automationName: "testAutomation",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });

      await publishAutomationEventAsync(
        eventBus,
        triggeredAutomations,
        new Date("2026-05-10T10:00:00Z"),
      );
      assert.equal(manager.lastResult, 75);

      // Second call with NO automations triggered — value changes to 0
      // Timeout should reset because value changed (75 → 0)
      await publishAutomationEventAsync(eventBus, new Map(), new Date("2026-05-10T10:01:00Z"));
      assert.equal(manager.lastResult, 0);

      // Third call 5s later — blocked by new timeout (value changed 75→0 at T+60).
      // lastResult preserves the last successfully resolved value (0), not undefined.
      await publishAutomationEventAsync(eventBus, new Map(), new Date("2026-05-10T10:01:05Z"));
      assert.equal(manager.lastResult, 0);
    });

    it("should reset timeout when value changes from 0 to 75 (automation triggers after no-trigger)", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 75,
          precedence: "Normal",
        },
      ]);
      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60,
      );

      // First call with NO automations triggered — sets value to 0
      await publishAutomationEventAsync(eventBus, new Map(), new Date("2026-05-10T10:00:00Z"));
      assert.equal(manager.lastResult, 0);

      // Second call with automation triggered — value changes to 75
      // Timeout should reset because value changed (0 → 75)
      const triggeredAutomations = new Map<number, IAutomationEventPayload>();
      triggeredAutomations.set(1, {
        automationId: 1,
        automationName: "testAutomation",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });

      await publishAutomationEventAsync(
        eventBus,
        triggeredAutomations,
        new Date("2026-05-10T10:01:00Z"),
      );
      assert.equal(manager.lastResult, 75);

      // Third call 5s later — blocked by new timeout (value changed 0→75 at T+60).
      // lastResult preserves the last successfully resolved value (75), not undefined.
      await publishAutomationEventAsync(
        eventBus,
        triggeredAutomations,
        new Date("2026-05-10T10:01:05Z"),
      );
      assert.equal(manager.lastResult, 75);
    });

    it("should not reset timeout when no automations triggered repeatedly (same value 0)", async () => {
      let actionCallCount = 0;
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 75,
          precedence: "Normal",
        },
      ]);
      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => {
          actionCallCount++;
          return true;
        },
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60,
      );

      // First call with no automations triggered — sets value to 0
      await publishAutomationEventAsync(eventBus, new Map(), new Date("2026-05-10T10:00:00Z"));
      assert.equal(manager.lastResult, 0);
      assert.equal(actionCallCount, 1);

      // Second call at T+61 — timeout passed (61 >= 60), same value (0) resolved.
      // Fix: #lastRunAt stays T+0, so T+62 still passes the timeout.
      await publishAutomationEventAsync(eventBus, new Map(), new Date("2026-05-10T10:01:01Z"));
      assert.equal(manager.lastResult, 0);
      assert.equal(actionCallCount, 2);

      // Third call at T+62 — #lastRunAt still T+0, T+62 >= T+0+60s passes through.
      await publishAutomationEventAsync(eventBus, new Map(), new Date("2026-05-10T10:01:02Z"));
      assert.equal(manager.lastResult, 0);
      assert.equal(actionCallCount, 3);
    });

    it("should not reset timeout when value stays undefined (collision no-op)", async () => {
      let actionCallCount = 0;
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 50,
          precedence: "High",
        },
        {
          id: 2,
          automationId: 2,
          outputId: 1,
          value: 75,
          precedence: "High",
        },
      ]);
      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => {
          actionCallCount++;
          return true;
        },
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60,
      );

      // First call with both automations triggered — collision → undefined
      const triggeredBoth = new Map<number, IAutomationEventPayload>();
      triggeredBoth.set(1, {
        automationId: 1,
        automationName: "automation1",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });
      triggeredBoth.set(2, {
        automationId: 2,
        automationName: "automation2",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });

      await publishAutomationEventAsync(eventBus, triggeredBoth, new Date("2026-05-10T10:00:00Z"));
      assert.isUndefined(manager.lastResult);
      assert.equal(actionCallCount, 1);

      // Second call at T+61 — timeout passed, collision → undefined (same value).
      // Fix: #lastRunAt stays T+0 (undefined === undefined, no reset).
      await publishAutomationEventAsync(eventBus, triggeredBoth, new Date("2026-05-10T10:01:01Z"));
      assert.isUndefined(manager.lastResult);
      assert.equal(actionCallCount, 2);

      // Third call at T+62 — T+62 >= T+0+60s passes through, collision→undefined again.
      await publishAutomationEventAsync(eventBus, triggeredBoth, new Date("2026-05-10T10:01:02Z"));
      assert.isUndefined(manager.lastResult);
      assert.equal(actionCallCount, 3);
    });
  });

  describe("telemetry", () => {
    let telemetry: InMemoryTelemetry;

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
    });

    afterEach(async () => {
      await telemetry.unregisterAsync();
    });

    const triggered = (...automationIds: number[]) =>
      new Map<number, IAutomationEventPayload>(
        automationIds.map((automationId) => [
          automationId,
          {
            automationId,
            automationName: `Automation ${automationId}`,
            operator: "or",
            conditions: { allOf: [], anyOf: [], oneOf: [] },
          },
        ]),
      );

    const createManagerAsync = async (
      actions: { id: number; automationId: number; value: number }[],
      actionFunction: OutputActionFunction = async () => true,
    ) => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves(
        actions.map((action) => ({ ...action, outputId: 1, precedence: "Normal" })),
      );
      const manager = await OutputActionManager.createInstanceAsync(
        1,
        actionFunction,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60,
      );
      return { manager, eventBus };
    };

    const outputActionSpansAsync = async () =>
      (await telemetry.getFinishedSpansAsync(AUTOMATION_OUTPUT_ACTION_SPAN)).map(
        (span) => span.attributes,
      );

    it("records an applied change once, and nothing while the value stays the same", async () => {
      const { manager, eventBus } = await createManagerAsync([
        { id: 1, automationId: 1, value: 75 },
      ]);
      using _manager = manager;

      await publishAutomationEventAsync(eventBus, triggered(1), new Date("2026-05-10T10:00:00Z"));
      await publishAutomationEventAsync(eventBus, triggered(1), new Date("2026-05-10T10:00:01Z"));

      assert.deepEqual(await outputActionSpansAsync(), [
        {
          "sproot.output.id": 1,
          "sproot.automation.ids": [1],
          "sproot.output.value": 75,
          "sproot.outcome": "applied",
        },
      ]);
      assert.deepEqual(await telemetry.getDataPointsAsync(AUTOMATION_OUTPUT_ACTIONS_METRIC), [
        { attributes: { "sproot.output.id": 1, "sproot.outcome": "applied" }, value: 1 },
      ]);
    });

    it("records a change blocked by the timeout once, then applied when the timeout ends", async () => {
      const { manager, eventBus } = await createManagerAsync([
        { id: 1, automationId: 1, value: 75 },
      ]);
      using _manager = manager;

      await publishAutomationEventAsync(eventBus, triggered(1), new Date("2026-05-10T10:00:00Z"));
      await publishAutomationEventAsync(eventBus, triggered(), new Date("2026-05-10T10:00:15Z"));
      await publishAutomationEventAsync(eventBus, triggered(), new Date("2026-05-10T10:00:30Z"));
      await publishAutomationEventAsync(eventBus, triggered(), new Date("2026-05-10T10:01:00Z"));

      const spans = await outputActionSpansAsync();
      assert.deepEqual(
        spans.map((span) => [
          span["sproot.outcome"],
          span["sproot.automation.block_reason"],
          span["sproot.output.value"],
        ]),
        [
          ["applied", undefined, 75],
          ["blocked", "timeout", 0],
          ["applied", undefined, 0],
        ],
      );
      assert.equal(spans[1]!["sproot.output.timeout_remaining_seconds"], 45);
      assert.deepEqual(await telemetry.getDataPointsAsync(AUTOMATION_OUTPUT_ACTIONS_METRIC), [
        { attributes: { "sproot.output.id": 1, "sproot.outcome": "applied" }, value: 2 },
        {
          attributes: {
            "sproot.output.id": 1,
            "sproot.outcome": "blocked",
            "sproot.automation.block_reason": "timeout",
          },
          value: 1,
        },
      ]);
    });

    it("records a conflict between the highest-precedence actions as blocked", async () => {
      const { manager, eventBus } = await createManagerAsync([
        { id: 1, automationId: 1, value: 75 },
        { id: 2, automationId: 2, value: 25 },
      ]);
      using _manager = manager;

      await publishAutomationEventAsync(
        eventBus,
        triggered(1, 2),
        new Date("2026-05-10T10:00:00Z"),
      );
      await publishAutomationEventAsync(
        eventBus,
        triggered(1, 2),
        new Date("2026-05-10T10:01:00Z"),
      );

      assert.deepEqual(await outputActionSpansAsync(), [
        {
          "sproot.output.id": 1,
          "sproot.automation.ids": [1, 2],
          "sproot.outcome": "blocked",
          "sproot.automation.block_reason": "conflict",
        },
      ]);
    });

    it("records a change the output did not act on as blocked by manual control", async () => {
      const { manager, eventBus } = await createManagerAsync(
        [{ id: 1, automationId: 1, value: 75 }],
        async () => false,
      );
      using _manager = manager;

      await publishAutomationEventAsync(eventBus, triggered(1), new Date("2026-05-10T10:00:00Z"));

      const [span] = await outputActionSpansAsync();
      assert.equal(span!["sproot.outcome"], "blocked");
      assert.equal(span!["sproot.automation.block_reason"], "manual_control");
    });

    it("records the change in the trace of the event that caused it", async () => {
      const { manager, eventBus } = await createManagerAsync([
        { id: 1, automationId: 1, value: 75 },
      ]);
      using _manager = manager;

      await trace.getTracer("test").startActiveSpan("evaluation", async (span) => {
        await publishAutomationEventAsync(eventBus, triggered(1));
        span.end();
      });

      const [evaluation] = await telemetry.getFinishedSpansAsync("evaluation");
      const [outputAction] = await telemetry.getFinishedSpansAsync(AUTOMATION_OUTPUT_ACTION_SPAN);
      assert.equal(outputAction!.spanContext().traceId, evaluation!.spanContext().traceId);
    });

    it("marks the span failed when the output throws", async () => {
      const { manager, eventBus } = await createManagerAsync(
        [{ id: 1, automationId: 1, value: 75 }],
        async () => {
          throw new Error("device unreachable");
        },
      );
      using _manager = manager;

      await publishAutomationEventAsync(eventBus, triggered(1));

      const [span] = await telemetry.getFinishedSpansAsync(AUTOMATION_OUTPUT_ACTION_SPAN);
      assert.equal(span!.status.code, SpanStatusCode.ERROR);
      assert.deepEqual(await telemetry.getDataPointsAsync(AUTOMATION_OUTPUT_ACTIONS_METRIC), []);
    });
  });

  describe("curves", () => {
    let telemetry: InMemoryTelemetry;

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
    });

    afterEach(async () => {
      await telemetry.unregisterAsync();
    });

    /** Rises 1% a minute from 10% at 08:00 to 70% at 09:00. */
    const RISING_CURVE: OutputCurve = {
      input: "timeOfDay",
      points: [
        { time: "08:00", level: 10, transition: "linear" },
        { time: "09:00", level: 70, transition: "step" },
      ],
    };
    const curveAction = { id: 1, automationId: 1, value: null, curve: RISING_CURVE };
    const at = (hours: number, minutes: number, seconds = 0) =>
      new Date(2026, 4, 10, hours, minutes, seconds);

    const createHarnessAsync = async (
      actions: Partial<SDBOutputAction>[],
      {
        timeout = 0,
        isPwm = true,
        eventTimes = {},
        readSensor,
      }: {
        timeout?: number;
        isPwm?: boolean;
        eventTimes?: EventTimes;
        readSensor?: SensorReadingLookup;
      } = {},
    ) => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves(
        actions.map(
          (action) => ({ outputId: 1, precedence: "Normal", ...action }) as SDBOutputAction,
        ),
      );
      const manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        timeout,
        () => isPwm,
      );
      const evaluateAsync = async (now: Date, ...automationIds: number[]) => {
        await publishAutomationEventAsync(
          eventBus,
          new Map(
            automationIds.map((automationId) => [
              automationId,
              {
                automationId,
                automationName: `Automation ${automationId}`,
                operator: "or",
                conditions: { allOf: [], anyOf: [], oneOf: [] },
              },
            ]),
          ),
          now,
          eventTimes,
          readSensor,
        );
        return manager.lastResult;
      };
      return { manager, evaluateAsync };
    };

    describe("of a sensor", () => {
      const curve: OutputCurve = {
        input: "sensor",
        sensorId: 5,
        readingType: ReadingType.temperature,
        points: [
          { reading: 20, level: 0, transition: "linear" },
          { reading: 30, level: 100, transition: "linear" },
        ],
        fallbackLevel: 35,
      };
      const sensorAction = { id: 1, automationId: 1, value: null, curve };

      it("follows the reading, within the range", async () => {
        let reading = 24;
        const readSensor = sinon.spy((_sensorId: number, _readingType: ReadingType) => reading);
        const range = { minimum: 10, maximum: 60, fit: "clamp", belowMinimum: "raise" } as const;
        const { manager, evaluateAsync } = await createHarnessAsync([{ ...sensorAction, range }], {
          readSensor,
        });
        using _manager = manager;

        assert.equal(await evaluateAsync(at(8, 0), 1), 40);
        reading = 29;
        assert.equal(await evaluateAsync(at(8, 1), 1), 60);
        reading = 20.5;
        assert.equal(await evaluateAsync(at(8, 2), 1), 10);
        sinon.assert.alwaysCalledWithExactly(readSensor, 5, ReadingType.temperature);
      });

      it("uses the fallback level as it is when the reading is missing", async () => {
        const range = { minimum: 50, maximum: 60, fit: "clamp", belowMinimum: "raise" } as const;
        const { manager, evaluateAsync } = await createHarnessAsync([{ ...sensorAction, range }], {
          readSensor: () => null,
        });
        using _manager = manager;
        assert.equal(await evaluateAsync(at(8, 0), 1), 35);
      });

      it("keeps the output as it is while it waits, without starting the timeout", async () => {
        let reading: number | undefined = 25;
        const { manager, evaluateAsync } = await createHarnessAsync([sensorAction], {
          timeout: 60,
          readSensor: () => reading,
        });
        using _manager = manager;

        reading = undefined;
        assert.isUndefined(await evaluateAsync(at(8, 0), 1));
        reading = 25;
        assert.equal(await evaluateAsync(at(8, 0, 1), 1), 50);
        reading = undefined;
        assert.equal(await evaluateAsync(at(8, 5), 1), 50);
      });

      it("only waits for the actions that decide the value", async () => {
        const { manager, evaluateAsync } = await createHarnessAsync(
          [sensorAction, { id: 2, automationId: 2, value: 80, precedence: "High" }],
          { readSensor: () => undefined },
        );
        using _manager = manager;
        assert.equal(await evaluateAsync(at(8, 0), 1, 2), 80);
        assert.equal(await evaluateAsync(at(8, 1), 1), 80);
        assert.equal(await evaluateAsync(at(8, 2)), 0);
      });
    });

    it("follows the curve while the automation is triggered, and turns off after", async () => {
      const { manager, evaluateAsync } = await createHarnessAsync([curveAction]);
      using _manager = manager;

      assert.equal(await evaluateAsync(at(8, 0), 1), 10);
      assert.equal(await evaluateAsync(at(8, 30), 1), 40);
      assert.equal(await evaluateAsync(at(9, 0), 1), 70);
      assert.equal(await evaluateAsync(at(9, 1)), 0);
    });

    it("follows solar points at the times that come with the event", async () => {
      const curve: OutputCurve = {
        input: "timeOfDay",
        points: [
          { time: "sunrise", level: 25, transition: "step" },
          { time: "sunset", offsetSeconds: -3600, level: 5, transition: "step" },
        ],
      };
      const { manager, evaluateAsync } = await createHarnessAsync([{ ...curveAction, curve }], {
        eventTimes: { sunrise: 7 * 3600, sunset: 17 * 3600 },
      });
      using _manager = manager;

      assert.equal(await evaluateAsync(at(6, 59), 1), 5);
      assert.equal(await evaluateAsync(at(7, 0), 1), 25);
      assert.equal(await evaluateAsync(at(16, 0), 1), 5);
    });

    it("holds its value during the timeout, then goes to the curve's current value", async () => {
      const { manager, evaluateAsync } = await createHarnessAsync([curveAction], { timeout: 600 });
      using _manager = manager;

      assert.equal(await evaluateAsync(at(8, 0), 1), 10);
      assert.equal(await evaluateAsync(at(8, 9, 59), 1), 10);
      assert.equal(await evaluateAsync(at(8, 10), 1), 20);
      assert.equal(await evaluateAsync(at(8, 19, 59), 1), 20);
      assert.equal(await evaluateAsync(at(8, 20), 1), 30);
    });

    it("does not restart the timeout while the curve stays at the same percentage", async () => {
      const { manager, evaluateAsync } = await createHarnessAsync([curveAction], { timeout: 600 });
      using _manager = manager;

      assert.equal(await evaluateAsync(at(9, 0), 1), 70);
      assert.equal(await evaluateAsync(at(9, 10), 1), 70);
      assert.equal(await evaluateAsync(at(9, 10, 1)), 0);
    });

    it("makes an Emergency action wait for the timeout", async () => {
      const { manager, evaluateAsync } = await createHarnessAsync(
        [curveAction, { id: 2, automationId: 2, value: 0, precedence: "Emergency" }],
        { timeout: 600 },
      );
      using _manager = manager;

      assert.equal(await evaluateAsync(at(8, 0), 1), 10);
      assert.equal(await evaluateAsync(at(8, 10), 1), 20);
      assert.equal(await evaluateAsync(at(8, 11), 1, 2), 20);
      assert.equal(await evaluateAsync(at(8, 20), 1, 2), 0);
    });

    it("conflicts with an action of the same precedence only while their levels differ", async () => {
      const { manager, evaluateAsync } = await createHarnessAsync([
        curveAction,
        { id: 2, automationId: 2, value: 40 },
      ]);
      using _manager = manager;

      await evaluateAsync(at(8, 20), 1, 2);
      assert.deepEqual(
        manager.activeConflict?.actions.map((action) => action.value),
        [30, 40],
      );
      assert.equal(await evaluateAsync(at(8, 30), 1, 2), 40);
      assert.isNull(manager.activeConflict);
    });

    it("keeps a curve and a fixed value within the action's range", async () => {
      const range = { minimum: 20, maximum: 50, fit: "clamp", belowMinimum: "off" } as const;
      const { manager, evaluateAsync } = await createHarnessAsync([
        { ...curveAction, range },
        { id: 2, automationId: 2, value: 90, range },
      ]);
      using _manager = manager;

      assert.equal(await evaluateAsync(at(8, 9), 1), 0);
      assert.equal(await evaluateAsync(at(8, 10), 1), 20);
      assert.equal(await evaluateAsync(at(9, 0), 1), 50);
      assert.equal(await evaluateAsync(at(9, 1), 2), 50);
    });

    it("does not restart the timeout while the range holds a moving curve in place", async () => {
      const range = { minimum: 0, maximum: 20, fit: "clamp", belowMinimum: "raise" } as const;
      const { manager, evaluateAsync } = await createHarnessAsync([{ ...curveAction, range }], {
        timeout: 600,
      });
      using _manager = manager;

      assert.equal(await evaluateAsync(at(8, 10), 1), 20);
      assert.equal(await evaluateAsync(at(8, 19), 1), 20);
      assert.equal(await evaluateAsync(at(8, 20)), 0);
    });

    it("switches a non-PWM output at the range's minimum", async () => {
      const range = { minimum: 40, maximum: 100, fit: "clamp", belowMinimum: "off" } as const;
      const { manager, evaluateAsync } = await createHarnessAsync([{ ...curveAction, range }], {
        isPwm: false,
      });
      using _manager = manager;

      assert.equal(await evaluateAsync(at(8, 29), 1), 0);
      assert.equal(await evaluateAsync(at(8, 30), 1), 100);
    });

    it("follows a repeating curve, one step per timeout", async () => {
      const curve: OutputCurve = {
        input: "cycle",
        everySeconds: 60,
        points: [
          { atSeconds: 0, level: 0, transition: "linear" },
          { atSeconds: 30, level: 90, transition: "step" },
        ],
      };
      const { manager, evaluateAsync } = await createHarnessAsync(
        [{ id: 1, automationId: 1, value: null, curve }],
        { timeout: 10 },
      );
      using _manager = manager;

      const levels: (number | undefined)[] = [];
      for (let seconds = 0; seconds < 70; seconds += 5) {
        levels.push(await evaluateAsync(at(8, 0, seconds), 1));
      }
      assert.deepEqual(levels, [0, 0, 30, 30, 60, 60, 90, 90, 90, 90, 90, 90, 0, 0]);
    });

    it("varies a fixed value over time, within the action's range", async () => {
      const variation = { seed: 7, drift: { amount: 30, everyMinutes: 10 } };
      const range = { minimum: 45, maximum: 60, fit: "clamp", belowMinimum: "raise" } as const;
      const { manager, evaluateAsync } = await createHarnessAsync([
        { id: 1, automationId: 1, value: 50, variation, range },
        { id: 2, automationId: 2, value: 0, variation },
      ]);
      using _manager = manager;

      const levels: (number | undefined)[] = [];
      for (let minutes = 0; minutes < 240; minutes++) {
        levels.push(await evaluateAsync(at(8, minutes), 1));
      }
      assert.include(levels, 45);
      assert.include(levels, 60);
      assert.isTrue(levels.every((level) => level! >= 45 && level! <= 60));
      assert.equal(await evaluateAsync(at(13, 0), 1), await evaluateAsync(at(13, 0), 1));
      assert.equal(await evaluateAsync(at(14, 0), 2), 0);
    });

    it("moves to a varying value once per timeout", async () => {
      const variation = { seed: 7, drift: { amount: 40, everyMinutes: 5 } };
      const { manager, evaluateAsync } = await createHarnessAsync(
        [{ id: 1, automationId: 1, value: 50, variation }],
        { timeout: 600 },
      );
      using _manager = manager;

      const first = await evaluateAsync(at(8, 0), 1);
      for (let minutes = 1; minutes < 10; minutes++) {
        assert.equal(await evaluateAsync(at(8, minutes), 1), first);
      }
      let changes = 0;
      let last = first;
      for (let minutes = 10; minutes < 70; minutes++) {
        const level = await evaluateAsync(at(8, minutes), 1);
        changes += level === last ? 0 : 1;
        last = level;
      }
      assert.isAtLeast(changes, 3);
      assert.isAtMost(changes, 6);
    });

    it("does not restart the timeout of a non-PWM output that stays on", async () => {
      const { manager, evaluateAsync } = await createHarnessAsync([curveAction], {
        timeout: 600,
        isPwm: false,
      });
      using _manager = manager;

      assert.equal(await evaluateAsync(at(8, 0), 1), 100);
      assert.equal(await evaluateAsync(at(8, 10), 1), 100);
      assert.equal(await evaluateAsync(at(8, 20), 1), 100);
      assert.equal(await evaluateAsync(at(8, 23)), 0);
    });

    it("decides conflicts of a non-PWM output on the requested levels", async () => {
      const { manager, evaluateAsync } = await createHarnessAsync(
        [
          { id: 1, automationId: 1, value: 40 },
          { id: 2, automationId: 2, value: 60 },
        ],
        { isPwm: false },
      );
      using _manager = manager;

      assert.isUndefined(await evaluateAsync(at(8, 0), 1, 2));
      assert.isNotNull(manager.activeConflict);
    });

    it("records no blocked change for the levels a curve passes through, but does for turning off", async () => {
      const { manager, evaluateAsync } = await createHarnessAsync([curveAction], { timeout: 600 });
      using _manager = manager;

      await evaluateAsync(at(8, 0), 1);
      await evaluateAsync(at(8, 3), 1);
      await evaluateAsync(at(8, 6), 1);
      await evaluateAsync(at(8, 9));
      await evaluateAsync(at(8, 10), 1);

      const spans = await telemetry.getFinishedSpansAsync(AUTOMATION_OUTPUT_ACTION_SPAN);
      assert.deepEqual(
        spans.map(({ attributes }) => [
          attributes["sproot.outcome"],
          attributes["sproot.output.value"],
        ]),
        [
          ["applied", 10],
          ["blocked", 0],
          ["applied", 20],
        ],
      );
    });
  });

  describe("reloadActionsAsync", () => {
    it("should load actions from database", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 50,
          precedence: "Normal",
        },
      ]);
      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        0,
      );

      const triggeredAutomations = new Map<number, IAutomationEventPayload>();
      triggeredAutomations.set(1, {
        automationId: 1,
        automationName: "testAutomation",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });

      // Call with value 50
      await publishAutomationEventAsync(eventBus, triggeredAutomations);
      assert.equal(manager.lastResult, 50);
    });

    it("should keep the highest-precedence action per automation regardless of database row order", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 2,
          automationId: 1,
          outputId: 1,
          value: 0,
          precedence: "High",
          automationName: "automation1",
        },
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 100,
          precedence: "Normal",
          automationName: "automation1",
        },
        {
          id: 3,
          automationId: 2,
          outputId: 1,
          value: 100,
          precedence: "High",
          automationName: "automation2",
        },
      ]);

      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        0,
      );

      assert.deepEqual(manager.actionWarnings, [
        {
          precedence: "High",
          actions: [
            { automationId: 1, automationName: "automation1" },
            { automationId: 2, automationName: "automation2" },
          ],
        },
      ]);

      const triggeredAutomations = new Map<number, IAutomationEventPayload>();
      triggeredAutomations.set(1, {
        automationId: 1,
        automationName: "automation1",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });
      triggeredAutomations.set(2, {
        automationId: 2,
        automationName: "automation2",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });

      await publishAutomationEventAsync(eventBus, triggeredAutomations);

      assert.deepEqual(manager.activeConflict, {
        precedence: "High",
        actions: [
          { automationId: 1, automationName: "automation1", value: 0 },
          { automationId: 2, automationName: "automation2", value: 100 },
        ],
      });
    });

    it("should load actions from database on 'OutputActionsUpdated' event", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 50,
          precedence: "Normal",
        },
      ]);
      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        0,
      );

      const triggeredAutomations = new Map<number, IAutomationEventPayload>();
      triggeredAutomations.set(1, {
        automationId: 1,
        automationName: "testAutomation",
        operator: "or",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
      });

      // First call with value 50
      await publishAutomationEventAsync(eventBus, triggeredAutomations);
      assert.equal(manager.lastResult, 50);

      // Change the action value
      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 75,
          precedence: "Normal",
        },
      ]);

      // Second call should see updated value
      await eventBus.publishAsync(
        new OutputActionAddedEvent({
          action: {
            id: 1,
            automationId: 1,
            outputId: 1,
            value: 75,
            precedence: "Normal",
          },
        }),
      );
      await new Promise((resolve) => setImmediate(resolve));
      await publishAutomationEventAsync(eventBus, triggeredAutomations);
      assert.equal(manager.lastResult, 75);
    });
  });

  describe("createInstanceAsync", () => {
    it("should create manager and load actions", async () => {
      const sprootDB = createStubSprootDB();
      const eventBus = new MemoryEventBus(mockLogger);

      sprootDB.automations.actions.output.getActionsByOutputIdAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 50,
          precedence: "Normal",
        },
        {
          id: 2,
          automationId: 2,
          outputId: 1,
          value: 75,
          precedence: "High",
        },
      ]);

      using manager = await OutputActionManager.createInstanceAsync(
        1,
        async () => true,
        eventBus,
        sprootDB.automations.actions.output,
        mockLogger,
        60,
      );

      // Manager should be created successfully
      assert.isNotNull(manager);
    });
  });

  describe("OutputAction", () => {
    it("should create action with correct properties", () => {
      const action = new OutputAction({
        id: 1,
        automationId: 1,
        outputId: 1,
        value: 75,
        precedence: "Emergency",
      });

      assert.equal(action.id, 1);
      assert.equal(action.automationId, 1);
      assert.equal(action.outputId, 1);
      assert.equal(action.value, 75);
      assert.equal(action.precedence, "Emergency");
    });
  });
});
