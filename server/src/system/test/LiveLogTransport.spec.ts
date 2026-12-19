import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { LiveLogTransport } from "../LiveLogTransport";
import { IEventBus } from "../../eventbus/IEventBus";
import { Events } from "../../eventbus/events/Events";
import { LogEvent } from "../../eventbus/events/logging/LogEvent";
import { MemoryEventBus } from "../../eventbus/MemoryEventBus";

describe("LiveLogTransport", () => {
  let eventBusMock: sinon.SinonStubbedInstance<IEventBus>;
  let logger: winston.Logger;
  let transport: LiveLogTransport;

  beforeEach(() => {
    eventBusMock = {
      publishAsync: sinon.stub().resolves(),
      subscribe: sinon.stub().returns(() => {}),
    } as unknown as sinon.SinonStubbedInstance<IEventBus>;
    logger = winston.createLogger({ silent: true });
    transport = new LiveLogTransport(eventBusMock, logger);
  });

  function getPublishedEvent(): LogEvent {
    return eventBusMock.publishAsync.firstCall.args[0] as LogEvent;
  }

  it("publishes one event per Winston log call", (done) => {
    const info = {
      level: "info",
      message: "test message",
      timestamp: "2024-01-15T10:30:00.000Z",
    };

    transport.log(info, () => {
      assert.isTrue(eventBusMock.publishAsync.calledOnce);
      const event = getPublishedEvent();
      assert.strictEqual(event.type, Events.LOG_EVENT);
      assert.strictEqual(event.payload.message, "test message");
      done();
    });
  });

  it("preserves timestamp from Winston info", (done) => {
    const info = {
      level: "warn",
      message: "warning message",
      timestamp: "2024-06-01T12:00:00.000Z",
    };

    transport.log(info, () => {
      const event = getPublishedEvent();
      assert.strictEqual(event.payload.timestamp, "2024-06-01T12:00:00.000Z");
      done();
    });
  });

  it("preserves level from Winston info", (done) => {
    const info = {
      level: "error",
      message: "error message",
      timestamp: "2024-01-15T10:30:00.000Z",
    };

    transport.log(info, () => {
      const event = getPublishedEvent();
      assert.strictEqual(event.payload.level, "error");
      done();
    });
  });

  it("preserves message from Winston info", (done) => {
    const info = {
      level: "debug",
      message: "debug message with %s and %d args",
      timestamp: "2024-01-15T10:30:00.000Z",
    };

    transport.log(info, () => {
      const event = getPublishedEvent();
      assert.strictEqual(event.payload.message, "debug message with %s and %d args");
      done();
    });
  });

  it("captures non-reserved keys as metadata", (done) => {
    const info = {
      level: "info",
      message: "user logged in",
      timestamp: "2024-01-15T10:30:00.000Z",
      userId: 42,
      ip: "192.168.1.1",
      session: "abc123",
    };

    transport.log(info, () => {
      const event = getPublishedEvent();
      assert.deepEqual(event.payload.metadata, {
        userId: 42,
        ip: "192.168.1.1",
        session: "abc123",
      });
      done();
    });
  });

  it("excludes reserved Winston keys from metadata", (done) => {
    const info = {
      level: "info",
      message: "test",
      timestamp: "2024-01-15T10:30:00.000Z",
      label: "my-label",
      splat: ["arg1"],
      stack: "Error: boom\n  at ...",
      levelLabel: "INFO",
      colorize: true,
      context: "test-context",
      err: new Error("boom"),
      customKey: "should-appear",
    };

    transport.log(info, () => {
      const event = getPublishedEvent();
      assert.deepEqual(event.payload.metadata, {
        customKey: "should-appear",
      });
      done();
    });
  });

  it("moves the error and structured fields from metadata into the message", (done) => {
    const info = {
      level: "error",
      message: "Failed to read ESP32_BME280 sensor",
      err: new Error("timeout"),
      "sproot.sensor.id": 7,
      "sproot.subcontroller.id": 2,
      durationMs: 12,
    };

    transport.log(info, () => {
      const event = getPublishedEvent();
      assert.deepEqual(event.payload.metadata, { durationMs: 12 });
      assert.strictEqual(
        event.payload.message,
        "Failed to read ESP32_BME280 sensor: timeout (sproot.sensor.id=7 sproot.subcontroller.id=2)",
      );
      done();
    });
  });

  it("omits metadata field when no non-reserved keys present", (done) => {
    const info = {
      level: "info",
      message: "test",
      timestamp: "2024-01-15T10:30:00.000Z",
    };

    transport.log(info, () => {
      const event = getPublishedEvent();
      assert.isUndefined(event.payload.metadata);
      done();
    });
  });

  it("does not publish failures of log event handlers", (done) => {
    const info = {
      level: "error",
      message: "Error handling event",
      "sproot.event.type": Events.LOG_EVENT,
    };

    transport.log(info, () => {
      assert.isTrue(eventBusMock.publishAsync.notCalled);
      done();
    });
  });

  it("publishes failures of handlers of other events", (done) => {
    const info = {
      level: "error",
      message: "Error handling event",
      err: new Error("boom"),
      "sproot.event.type": Events.SENSOR_MODIFIED_EVENT,
    };

    transport.log(info, () => {
      assert.isTrue(eventBusMock.publishAsync.calledOnce);
      assert.strictEqual(
        getPublishedEvent().payload.message,
        `Error handling event: boom (sproot.event.type=${Events.SENSOR_MODIFIED_EVENT})`,
      );
      done();
    });
  });

  it("runs a failing log event handler once per log line", async () => {
    const bufferedLogger = winston.createLogger({ transports: [] });
    const eventBus = new MemoryEventBus(bufferedLogger);
    bufferedLogger.add(new LiveLogTransport(eventBus, bufferedLogger));
    const failingHandler = sinon.stub().rejects(new Error("boom"));
    eventBus.subscribe(Events.LOG_EVENT, failingHandler);

    bufferedLogger.info("hello");
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.isTrue(failingHandler.calledOnce);
  });

  it("never throws when event bus publish throws", (done) => {
    eventBusMock.publishAsync.rejects(new Error("bus error"));
    const info = { level: "info", message: "test", timestamp: "now" };

    transport.log(info, () => {
      assert.isTrue(eventBusMock.publishAsync.calledOnce);
      done();
    });
  });

  it("always invokes callback even on error", (done) => {
    eventBusMock.publishAsync.rejects(new Error("bus error"));
    const info = { level: "info", message: "test", timestamp: "now" };
    let callbackInvoked = false;

    transport.log(info, () => {
      callbackInvoked = true;
    });

    // Small delay to let the transport process
    setTimeout(() => {
      assert.isTrue(callbackInvoked, "Callback should always be invoked");
      done();
    }, 50);
  });

  it("publishes event with correct type to event bus", (done) => {
    const info = {
      level: "info",
      message: "test",
      timestamp: "2024-01-15T10:30:00.000Z",
    };

    transport.log(info, () => {
      assert.isTrue(eventBusMock.publishAsync.calledOnce);
      const publishedEvent = getPublishedEvent();
      assert.strictEqual(publishedEvent.type, Events.LOG_EVENT);
      done();
    });
  });
});
