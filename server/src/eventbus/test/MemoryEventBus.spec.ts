import { assert } from "chai";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import sinon from "sinon";
import winston from "winston";
import { MemoryEventBus } from "../MemoryEventBus";
import { Events } from "../events/Events";
import { AutomationsEvaluatedEvent } from "../events/automations/AutomationsEvaluatedEvent";
import { NotificationActionAddedEvent } from "../events/actions/NotificationActionEvents";
import { OutputActionAddedEvent } from "../events/actions/OutputActionEvents";
import { LogEvent } from "../events/logging/LogEvent";
import { SensorModifiedEvent } from "../events/sensors/SensorModifiedEvent";
import {
  EVENT_BUS_EVENTS_METRIC,
  EVENT_BUS_HANDLER_DURATION_METRIC,
} from "../../telemetry/Metrics";
import { eventHandlerSpanName } from "../../telemetry/Spans";
import { InMemoryTelemetry } from "../../telemetry/test/InMemoryTelemetry";
import { triggeredPayload, notificationAction } from "../../test/stubs";

describe("MemoryEventBus", () => {
  let logger: winston.Logger;
  let eventBus: MemoryEventBus;

  beforeEach(() => {
    logger = winston.createLogger({ silent: true });
    eventBus = new MemoryEventBus(logger);
  });

  it("publishes to every subscriber for the matching event type", async () => {
    const firstHandler = sinon.stub().resolves();
    const secondHandler = sinon.stub().resolves();
    const event = new AutomationsEvaluatedEvent(
      triggeredPayload(
        new Map([
          [
            1,
            {
              automationId: 1,
              automationName: "Grow Lights",
              operator: "or",
              conditions: { allOf: [], anyOf: [], oneOf: [] },
            },
          ],
        ]),
      ),
    );

    eventBus.subscribe(Events.AUTOMATIONS_EVALUATED_EVENT, firstHandler);
    eventBus.subscribe(Events.AUTOMATIONS_EVALUATED_EVENT, secondHandler);

    await eventBus.publishAsync(event);

    assert.isTrue(firstHandler.calledOnceWithExactly(event));
    assert.isTrue(secondHandler.calledOnceWithExactly(event));
  });

  it("does not invoke subscribers registered for a different event type", async () => {
    const outputHandler = sinon.stub().resolves();
    const notificationHandler = sinon.stub().resolves();

    eventBus.subscribe(Events.OUTPUT_ACTION_ADDED_EVENT, outputHandler);
    eventBus.subscribe(Events.NOTIFICATION_ACTION_ADDED_EVENT, notificationHandler);

    await eventBus.publishAsync(
      new OutputActionAddedEvent({
        action: { id: 1, automationId: 1, outputId: 1, value: 10, precedence: "Normal" },
      }),
    );

    assert.isTrue(outputHandler.calledOnce);
    assert.isTrue(notificationHandler.notCalled);
  });

  it("resolves immediately when no subscribers exist", async () => {
    await eventBus.publishAsync(
      new OutputActionAddedEvent({
        action: { id: 1, automationId: 1, outputId: 1, value: 10, precedence: "Normal" },
      }),
    );
  });

  it("waits for asynchronous handlers before resolving publishAsync", async () => {
    let resolveHandler: (() => void) | undefined;
    const completedHandlers: string[] = [];

    eventBus.subscribe(Events.OUTPUT_ACTION_ADDED_EVENT, async () => {
      await new Promise<void>((resolve) => {
        resolveHandler = resolve;
      });
      completedHandlers.push("slow");
    });

    eventBus.subscribe(Events.OUTPUT_ACTION_ADDED_EVENT, async () => {
      completedHandlers.push("fast");
    });

    const publishPromise = eventBus.publishAsync(
      new OutputActionAddedEvent({
        action: { id: 1, automationId: 1, outputId: 1, value: 10, precedence: "Normal" },
      }),
    );
    await Promise.resolve();

    assert.deepEqual(completedHandlers, ["fast"]);

    resolveHandler!();
    await publishPromise;

    assert.sameMembers(completedHandlers, ["fast", "slow"]);
  });

  it("supports unsubscribing handlers and leaves remaining handlers active", async () => {
    const retainedHandler = sinon.stub().resolves();
    const removedHandler = sinon.stub().resolves();

    const unsubscribe = eventBus.subscribe(Events.OUTPUT_ACTION_ADDED_EVENT, removedHandler);
    eventBus.subscribe(Events.OUTPUT_ACTION_ADDED_EVENT, retainedHandler);

    unsubscribe();
    unsubscribe();

    await eventBus.publishAsync(
      new OutputActionAddedEvent({
        action: { id: 1, automationId: 1, outputId: 1, value: 10, precedence: "Normal" },
      }),
    );

    assert.isTrue(removedHandler.notCalled);
    assert.isTrue(retainedHandler.calledOnce);
  });

  it("allows a handler to unsubscribe itself without breaking the current dispatch", async () => {
    const persistentHandler = sinon.stub().resolves();
    const selfRemovingHandler = sinon.stub().callsFake(() => {
      unsubscribe();
    });

    const unsubscribe = eventBus.subscribe(Events.OUTPUT_ACTION_ADDED_EVENT, selfRemovingHandler);
    eventBus.subscribe(Events.OUTPUT_ACTION_ADDED_EVENT, persistentHandler);

    await eventBus.publishAsync(
      new OutputActionAddedEvent({
        action: { id: 1, automationId: 1, outputId: 1, value: 10, precedence: "Normal" },
      }),
    );
    await eventBus.publishAsync(
      new OutputActionAddedEvent({
        action: { id: 1, automationId: 1, outputId: 1, value: 10, precedence: "Normal" },
      }),
    );

    assert.isTrue(selfRemovingHandler.calledOnce);
    assert.isTrue(persistentHandler.calledTwice);
  });

  it("logs handler failures with the event type and error, and continues dispatching sibling handlers", async () => {
    const errorStub = sinon.stub(logger, "error");
    const successfulHandler = sinon.stub().resolves();
    const failure = new Error("boom");

    eventBus.subscribe(Events.NOTIFICATION_ACTION_ADDED_EVENT, async () => {
      throw failure;
    });
    eventBus.subscribe(Events.NOTIFICATION_ACTION_ADDED_EVENT, successfulHandler);

    await eventBus.publishAsync(
      new NotificationActionAddedEvent({
        action: notificationAction({ id: 1, automationId: 1, subject: "s", content: "c" }),
      }),
    );

    assert.isTrue(successfulHandler.calledOnce);
    assert.isTrue(errorStub.calledOnce);
    assert.deepEqual(errorStub.firstCall.args as unknown[], [
      "Error handling event",
      { "sproot.event.type": Events.NOTIFICATION_ACTION_ADDED_EVENT, err: failure },
    ]);
  });

  it("does not notify handlers subscribed after an earlier publish", async () => {
    const lateSubscriber = sinon.stub().resolves();

    await eventBus.publishAsync(
      new OutputActionAddedEvent({
        action: { id: 1, automationId: 1, outputId: 1, value: 10, precedence: "Normal" },
      }),
    );
    eventBus.subscribe(Events.OUTPUT_ACTION_ADDED_EVENT, lateSubscriber);
    await eventBus.publishAsync(
      new OutputActionAddedEvent({
        action: { id: 1, automationId: 1, outputId: 1, value: 10, precedence: "Normal" },
      }),
    );

    assert.isTrue(lateSubscriber.calledOnce);
  });

  describe("telemetry", () => {
    let telemetry: InMemoryTelemetry;

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
    });

    afterEach(async () => {
      sinon.restore();
      await telemetry.unregisterAsync();
    });

    function withParentSpanAsync(fn: () => Promise<void>): Promise<void> {
      return trace.getTracer("test").startActiveSpan("parent", async (span) => {
        try {
          await fn();
        } finally {
          span.end();
        }
      });
    }

    it("counts published events by type, including those with no subscribers", async () => {
      eventBus.subscribe(Events.SENSOR_MODIFIED_EVENT, sinon.stub().resolves());

      await eventBus.publishAsync(new SensorModifiedEvent({}));
      await eventBus.publishAsync(new SensorModifiedEvent({}));
      await eventBus.publishAsync(
        new OutputActionAddedEvent({
          action: { id: 1, automationId: 1, outputId: 1, value: 10, precedence: "Normal" },
        }),
      );

      assert.deepEqual(
        await telemetry.getSumValuesAsync(EVENT_BUS_EVENTS_METRIC, "sproot.event.type"),
        { [Events.SENSOR_MODIFIED_EVENT]: 2, [Events.OUTPUT_ACTION_ADDED_EVENT]: 1 },
      );
    });

    it("records each handler's time by event type and outcome", async () => {
      sinon.stub(logger, "error");
      eventBus.subscribe(Events.SENSOR_MODIFIED_EVENT, sinon.stub().resolves());
      eventBus.subscribe(Events.SENSOR_MODIFIED_EVENT, sinon.stub().rejects(new Error("boom")));
      eventBus.subscribe(Events.OUTPUT_ACTION_ADDED_EVENT, sinon.stub().resolves());

      await eventBus.publishAsync(new SensorModifiedEvent({}));
      await eventBus.publishAsync(
        new OutputActionAddedEvent({
          action: { id: 1, automationId: 1, outputId: 1, value: 10, precedence: "Normal" },
        }),
      );

      assert.sameDeepMembers(
        await telemetry.getHistogramCountsAsync(EVENT_BUS_HANDLER_DURATION_METRIC),
        [
          {
            "sproot.event.type": Events.SENSOR_MODIFIED_EVENT,
            "sproot.outcome": "success",
            count: 1,
          },
          {
            "sproot.event.type": Events.SENSOR_MODIFIED_EVENT,
            "sproot.outcome": "failure",
            count: 1,
          },
          {
            "sproot.event.type": Events.OUTPUT_ACTION_ADDED_EVENT,
            "sproot.outcome": "success",
            count: 1,
          },
        ],
      );
    });

    it("records a failure when a handler throws synchronously", async () => {
      sinon.stub(logger, "error");
      eventBus.subscribe(Events.SENSOR_MODIFIED_EVENT, () => {
        throw new Error("boom");
      });

      await eventBus.publishAsync(new SensorModifiedEvent({}));

      assert.deepEqual(await telemetry.getHistogramCountsAsync(EVENT_BUS_HANDLER_DURATION_METRIC), [
        {
          "sproot.event.type": Events.SENSOR_MODIFIED_EVENT,
          "sproot.outcome": "failure",
          count: 1,
        },
      ]);
    });

    it("runs each handler in a child span of the publisher's span, marked failed when it throws", async () => {
      sinon.stub(logger, "error");
      eventBus.subscribe(Events.SENSOR_MODIFIED_EVENT, sinon.stub().resolves());
      eventBus.subscribe(Events.SENSOR_MODIFIED_EVENT, sinon.stub().rejects(new Error("boom")));

      await withParentSpanAsync(() => eventBus.publishAsync(new SensorModifiedEvent({})));

      const [parent] = await telemetry.getFinishedSpansAsync("parent");
      const spans = await telemetry.getFinishedSpansAsync(
        eventHandlerSpanName(Events.SENSOR_MODIFIED_EVENT),
      );
      assert.lengthOf(spans, 2);
      for (const span of spans) {
        assert.equal(span.parentSpanContext?.spanId, parent!.spanContext().spanId);
        assert.equal(span.attributes["sproot.event.type"], Events.SENSOR_MODIFIED_EVENT);
      }
      assert.sameMembers(
        spans.map((span) => span.status.code),
        [SpanStatusCode.UNSET, SpanStatusCode.ERROR],
      );
    });

    it("records no handler span when no span is active", async () => {
      eventBus.subscribe(Events.SENSOR_MODIFIED_EVENT, sinon.stub().resolves());

      await eventBus.publishAsync(new SensorModifiedEvent({}));

      assert.isEmpty(await telemetry.getAllFinishedSpansAsync());
    });

    it("records log event handlers in metrics but not in spans", async () => {
      eventBus.subscribe(Events.LOG_EVENT, sinon.stub().resolves());

      await withParentSpanAsync(() =>
        eventBus.publishAsync(
          new LogEvent({ timestamp: new Date().toISOString(), level: "info", message: "hello" }),
        ),
      );

      assert.deepEqual(
        (await telemetry.getAllFinishedSpansAsync()).map((span) => span.name),
        ["parent"],
      );
      assert.deepEqual(await telemetry.getHistogramCountsAsync(EVENT_BUS_HANDLER_DURATION_METRIC), [
        { "sproot.event.type": Events.LOG_EVENT, "sproot.outcome": "success", count: 1 },
      ]);
    });
  });
});
