// server/src/api/v2/system/test/LogStreamHandler.spec.ts
import { assert } from "chai";
import sinon, { SinonStub } from "sinon";
import express, { Express, Request, Response } from "express";
import winston from "winston";
import { MemoryEventBus } from "../../../../eventbus/MemoryEventBus";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { LogHistoryService } from "../../../../system/LogHistoryService";
import { LogEvent } from "../../../../eventbus/events/logging/LogEvent";
import { logStreamHandler } from "../LogStreamHandler";
import { EventEmitter } from "events";
import { InMemoryTelemetry } from "../../../../telemetry/test/InMemoryTelemetry";
import { OPEN_STREAMS_METRIC } from "../../../../telemetry/Streams";

type MockResponse = EventEmitter & {
  write: SinonStub;
  setHeader: SinonStub;
  flushHeaders: SinonStub;
  writableEnded: boolean;
};

describe("logStreamHandler", () => {
  let eventBus: MemoryEventBus;
  let logHistoryService: LogHistoryService;
  let logger: winston.Logger;
  let app: Express;
  let mockRes: MockResponse;

  function createMockResponse(): void {
    mockRes = Object.assign(new EventEmitter(), {
      write: sinon.stub(),
      setHeader: sinon.stub(),
      flushHeaders: sinon.stub(),
      writableEnded: false,
    });
  }

  function createMockRequest(_app: Express): Request {
    return {
      app: {
        get: (key: string) => {
          if (key === DI_KEYS.LogHistoryService) return logHistoryService;
          if (key === DI_KEYS.EventBus) return eventBus;
          return undefined;
        },
      },
    } as unknown as Request;
  }

  beforeEach(() => {
    logger = winston.createLogger({ silent: true });
    eventBus = new MemoryEventBus(logger);
    logHistoryService = new LogHistoryService(200, eventBus);
    app = express();
  });

  afterEach(() => {
    sinon.restore();
    // Clean up heartbeat interval and event bus subscription left by handler.
    // Tests that explicitly test disconnect (emit "close" themselves) will
    // have already cleaned up — emitting "close" again is a no-op.
    mockRes?.emit("close");
  });

  it("sends SSE headers", () => {
    createMockResponse();
    const req = createMockRequest(app);

    logStreamHandler(req, mockRes as unknown as Response);

    assert.isTrue(
      (mockRes.setHeader as sinon.SinonStub).calledWith(
        "Content-Type",
        "text/event-stream; charset=utf-8",
      ),
    );
    assert.isTrue((mockRes.setHeader as sinon.SinonStub).calledWith("Cache-Control", "no-cache"));
    assert.isTrue((mockRes.setHeader as sinon.SinonStub).calledWith("Connection", "keep-alive"));
    assert.isTrue((mockRes.setHeader as sinon.SinonStub).calledWith("X-Accel-Buffering", "no"));
    assert.isTrue(mockRes.flushHeaders.calledOnce);
  });

  it("sends history events as SSE data frames", async () => {
    createMockResponse();
    const req = createMockRequest(app);

    const event1 = new LogEvent({
      timestamp: "2024-01-01T00:00:00.000Z",
      level: "info",
      message: "first",
    });
    const event2 = new LogEvent({
      timestamp: "2024-01-01T00:00:01.000Z",
      level: "warn",
      message: "second",
    });

    await eventBus.publishAsync(event1);
    await eventBus.publishAsync(event2);

    logStreamHandler(req, mockRes as unknown as Response);

    const writeCalls = mockRes.write.args.map((a: unknown[]) => String(a[0]));
    assert.isAtLeast(writeCalls.length, 2);

    const firstData = JSON.parse(writeCalls[0]!.replace(/^data: /, ""));
    assert.strictEqual(firstData.message, "first");
    assert.strictEqual(firstData.level, "info");

    const secondData = JSON.parse(writeCalls[1]!.replace(/^data: /, ""));
    assert.strictEqual(secondData.message, "second");
    assert.strictEqual(secondData.level, "warn");
  });

  it("sends no data frames when history is empty", () => {
    createMockResponse();
    const req = createMockRequest(app);

    logStreamHandler(req, mockRes as unknown as Response);

    assert.isFalse(mockRes.write.called);
  });

  it("streams new log events via event bus subscription", async () => {
    createMockResponse();
    const req = createMockRequest(app);

    logStreamHandler(req, mockRes as unknown as Response);

    const newEvent = new LogEvent({
      timestamp: "2024-01-01T00:00:02.000Z",
      level: "error",
      message: "streaming test",
    });

    // Publish via event bus (mimics what LiveLogTransport does)
    await eventBus.publishAsync(newEvent);

    const writeCalls = mockRes.write.args.map((a: unknown[]) => String(a[0]));
    const streamingData = writeCalls.find((w: string) => w.includes("streaming test"));
    assert.isDefined(streamingData);
    assert.strictEqual(JSON.parse(streamingData!.replace(/^data: /, "")).level, "error");
  });

  it("deduplicates events that appear in both history and live stream", async () => {
    const eventId = "dedup-test-id";
    const event = new LogEvent(
      { timestamp: "2024-01-01T00:00:00.000Z", level: "info", message: "dedup test" },
      eventId,
    );

    await eventBus.publishAsync(event);

    createMockResponse();
    const req = createMockRequest(app);

    logStreamHandler(req, mockRes as unknown as Response);

    // Clear history writes so we only count live stream writes
    mockRes.write.resetHistory();

    // Publish the same event again via event bus (same eventId)
    await eventBus.publishAsync(event);

    const writeCalls = mockRes.write.args.map((a: unknown[]) => String(a[0]));
    const dedupCount = writeCalls.filter((w: string) => w.includes("dedup test")).length;
    assert.strictEqual(
      dedupCount,
      0,
      "Event with same eventId should not appear again in live stream",
    );
  });

  it("unsubscribes from event bus on disconnect", async () => {
    createMockResponse();
    const req = createMockRequest(app);

    logStreamHandler(req, mockRes as unknown as Response);

    // Emit close to trigger cleanup
    mockRes.emit("close");

    // After close, the event bus should have no more subscribers for LOG_EVENT
    // We verify by publishing an event and confirming nothing is written
    mockRes.write.resetHistory();
    const testEvent = new LogEvent({
      timestamp: "2024-01-01T00:00:00.000Z",
      level: "info",
      message: "after-close",
    });
    await eventBus.publishAsync(testEvent);
    assert.isFalse(mockRes.write.called, "No writes should occur after unsubscribe");
  });

  it("stops heartbeat timer on disconnect", () => {
    const clearIntervalStub = sinon.stub(global, "clearInterval");
    const setIntervalStub = sinon.stub(global, "setInterval").returns(42 as never);

    createMockResponse();
    const req = createMockRequest(app);

    logStreamHandler(req, mockRes as unknown as Response);

    assert.isTrue(setIntervalStub.calledOnce, "setInterval should be called once for heartbeat");

    mockRes.emit("close");

    assert.isTrue(
      clearIntervalStub.calledWith(42),
      "clearInterval should be called with the heartbeat interval ID on disconnect",
    );
  });

  it("does not write after response is ended", () => {
    createMockResponse();
    mockRes.writableEnded = true;
    const req = createMockRequest(app);

    logStreamHandler(req, mockRes as unknown as Response);

    // Headers should still be set, but no writes should occur
    assert.isTrue(mockRes.flushHeaders.calledOnce);
    assert.isFalse(mockRes.write.called);
  });

  it("counts the log stream as open until the client disconnects", async () => {
    const telemetry = new InMemoryTelemetry();
    telemetry.register();
    try {
      createMockResponse();
      const getOpenStreamsAsync = () =>
        telemetry.getSumValuesAsync(OPEN_STREAMS_METRIC, "sproot.stream.type");

      logStreamHandler(createMockRequest(app), mockRes as unknown as Response);
      assert.deepEqual(await getOpenStreamsAsync(), { log: 1 });

      mockRes.emit("close");
      assert.deepEqual(await getOpenStreamsAsync(), { log: 0 });
    } finally {
      await telemetry.unregisterAsync();
    }
  });
});
