import { assert } from "chai";
import { SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import {
  cronRunSpanName,
  detachFromTrace,
  epochMilliseconds,
  linkToActiveSpan,
  recordSpanFailure,
  startRootSpan,
  withChildSpanAsync,
  withRootSpanAsync,
  withSpanAsync,
} from "../Spans";
import { InMemoryTelemetry } from "./InMemoryTelemetry";

describe("Spans", () => {
  let telemetry: InMemoryTelemetry;

  beforeEach(() => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
  });

  afterEach(async () => {
    await telemetry.unregisterAsync();
  });

  function withParentSpanAsync<T>(fn: () => Promise<T>): Promise<T> {
    return trace.getTracer("test").startActiveSpan("parent", async (span) => {
      try {
        return await fn();
      } finally {
        span.end();
      }
    });
  }

  async function getParentAsync() {
    return (await telemetry.getFinishedSpansAsync("parent"))[0]!;
  }

  function activeTraceIdInTimerAsync(): Promise<string | undefined> {
    return new Promise((resolve) =>
      setTimeout(() => resolve(trace.getActiveSpan()?.spanContext().traceId), 1),
    );
  }

  describe("epochMilliseconds", () => {
    it("returns the time since the epoch", () => {
      assert.approximately(epochMilliseconds(), Date.now(), 50);
    });
  });

  describe("recordSpanFailure", () => {
    it("sets an error status with an exception event for an Error", async () => {
      await withRootSpanAsync("failed", {}, async (span) => {
        recordSpanFailure(span, new Error("socket closed"));
      });

      const [span] = await telemetry.getFinishedSpansAsync("failed");
      assert.equal(span!.status.code, SpanStatusCode.ERROR);
      assert.equal(span!.status.message, "socket closed");
      assert.lengthOf(span!.events, 1);
      assert.equal(span!.events[0]!.name, "exception");
    });

    it("sets an error status without an exception event for a value that is not an Error", async () => {
      await withRootSpanAsync("failed", {}, async (span) => {
        recordSpanFailure(span, "Upstream responded with status 503");
      });

      const [span] = await telemetry.getFinishedSpansAsync("failed");
      assert.equal(span!.status.code, SpanStatusCode.ERROR);
      assert.equal(span!.status.message, "Upstream responded with status 503");
      assert.isEmpty(span!.events);
    });
  });

  describe("cronRunSpanName", () => {
    it("names the span after the job", () => {
      assert.equal(cronRunSpanName("backup"), "cron backup");
    });
  });

  describe("detachFromTrace", () => {
    it("keeps a timer it creates out of the active trace", async () => {
      const [leaked, detached] = await withParentSpanAsync(() =>
        Promise.all([
          activeTraceIdInTimerAsync(),
          detachFromTrace(() => activeTraceIdInTimerAsync()),
        ]),
      );

      assert.equal(leaked, (await getParentAsync()).spanContext().traceId);
      assert.isUndefined(detached);
    });

    it("returns what the function returns", () => {
      assert.equal(
        detachFromTrace(() => 42),
        42,
      );
    });
  });

  describe("linkToActiveSpan", () => {
    it("links to the active span", async () => {
      const links = await withParentSpanAsync(async () => linkToActiveSpan());

      assert.lengthOf(links, 1);
      assert.deepEqual(links[0]!.context, (await getParentAsync()).spanContext());
    });

    it("returns no links when no span is active", () => {
      assert.deepEqual(linkToActiveSpan(), []);
    });
  });

  describe("withRootSpanAsync", () => {
    it("starts a new trace even inside another span, and returns the result", async () => {
      const result = await withParentSpanAsync(() =>
        withRootSpanAsync("work", { attributes: { "sproot.test": 1 } }, async () => "done"),
      );

      const [span] = await telemetry.getFinishedSpansAsync("work");
      assert.equal(result, "done");
      assert.isUndefined(span!.parentSpanContext);
      assert.notEqual(span!.spanContext().traceId, (await getParentAsync()).spanContext().traceId);
      assert.equal(span!.attributes["sproot.test"], 1);
    });

    it("marks the span failed and rethrows when the function throws", async () => {
      const error = new Error("boom");

      try {
        await withRootSpanAsync("work", {}, async () => {
          throw error;
        });
        assert.fail("expected an error");
      } catch (caught) {
        assert.strictEqual(caught, error);
      }

      const [span] = await telemetry.getFinishedSpansAsync("work");
      assert.equal(span!.status.code, SpanStatusCode.ERROR);
      assert.equal(span!.status.message, "boom");
      assert.equal(span!.events[0]!.name, "exception");
    });
  });

  describe("withSpanAsync", () => {
    it("records a child of the active span", async () => {
      await withParentSpanAsync(() => withSpanAsync("work", {}, async () => undefined));

      const [span] = await telemetry.getFinishedSpansAsync("work");
      assert.equal(span!.parentSpanContext?.spanId, (await getParentAsync()).spanContext().spanId);
    });

    it("starts a new trace when no span is active", async () => {
      await withSpanAsync("work", {}, async () => undefined);

      const [span] = await telemetry.getFinishedSpansAsync("work");
      assert.isUndefined(span!.parentSpanContext);
    });
  });

  describe("withChildSpanAsync", () => {
    it("records a child of the active span, of the given kind", async () => {
      await withParentSpanAsync(() =>
        withChildSpanAsync("work", { kind: SpanKind.CLIENT }, async (span) => {
          assert.exists(span);
        }),
      );

      const [span] = await telemetry.getFinishedSpansAsync("work");
      assert.equal(span!.kind, SpanKind.CLIENT);
      assert.equal(span!.parentSpanContext?.spanId, (await getParentAsync()).spanContext().spanId);
    });

    it("runs the function without a span when no span is active", async () => {
      const result = await withChildSpanAsync("work", {}, async (span) => span);

      assert.isUndefined(result);
      assert.isEmpty(await telemetry.getFinishedSpansAsync("work"));
    });
  });

  describe("startRootSpan", () => {
    it("starts a root span with links, without making it active", async () => {
      const activeInside = await withParentSpanAsync(async () => {
        const span = startRootSpan("work", { links: linkToActiveSpan() });
        const active = trace.getActiveSpan();
        span.end();
        return active;
      });

      const parent = await getParentAsync();
      const [span] = await telemetry.getFinishedSpansAsync("work");
      assert.isUndefined(span!.parentSpanContext);
      assert.deepEqual(span!.links[0]!.context, parent.spanContext());
      assert.equal(activeInside!.spanContext().spanId, parent.spanContext().spanId);
    });
  });
});
