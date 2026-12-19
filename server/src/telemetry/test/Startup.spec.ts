import { assert } from "chai";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import { ReadableSpan } from "@opentelemetry/sdk-trace";
import { currentTime, SERVER_STARTUP_SPAN, StartupTrace, startupStepSpanName } from "../Startup";
import { InMemoryTelemetry } from "./InMemoryTelemetry";

function toMilliseconds(time: ReadableSpan["startTime"]): number {
  return time[0] * 1000 + time[1] / 1e6;
}

describe("Startup", () => {
  let telemetry: InMemoryTelemetry;

  beforeEach(() => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
  });

  afterEach(async () => {
    await telemetry.unregisterAsync();
  });

  async function getRootAsync(): Promise<ReadableSpan> {
    const roots = await telemetry.getFinishedSpansAsync(SERVER_STARTUP_SPAN);
    assert.lengthOf(roots, 1);
    return roots[0]!;
  }

  async function getStepAsync(step: string): Promise<ReadableSpan> {
    const steps = await telemetry.getFinishedSpansAsync(startupStepSpanName(step));
    assert.lengthOf(steps, 1);
    return steps[0]!;
  }

  function assertChildOf(child: ReadableSpan, parent: ReadableSpan): void {
    assert.equal(child.spanContext().traceId, parent.spanContext().traceId);
    assert.equal(child.parentSpanContext?.spanId, parent.spanContext().spanId);
  }

  describe("startupStepSpanName", () => {
    it("names the span after the step", () => {
      assert.equal(startupStepSpanName("migrations"), "startup migrations");
    });
  });

  describe("currentTime", () => {
    it("returns the time since the epoch", () => {
      assert.approximately(currentTime(), Date.now(), 50);
    });
  });

  describe("StartupTrace", () => {
    it("starts the root of a new trace when the process started", async () => {
      await trace.getTracer("test").startActiveSpan("unrelated", async (unrelated) => {
        new StartupTrace().end();
        unrelated.end();
      });

      const root = await getRootAsync();
      assert.isUndefined(root.parentSpanContext);
      assert.approximately(toMilliseconds(root.startTime), performance.timeOrigin, 1);
    });

    it("starts at the given time", async () => {
      new StartupTrace(1_700_000_000_000).end();

      assert.approximately(toMilliseconds((await getRootAsync()).startTime), 1_700_000_000_000, 1);
    });

    it("records a finished step between the given times", async () => {
      const startup = new StartupTrace(1_700_000_000_000);
      startup.recordStep("telemetry", 1_700_000_000_000, 1_700_000_000_250);
      startup.end();

      const step = await getStepAsync("telemetry");
      assertChildOf(step, await getRootAsync());
      assert.approximately(toMilliseconds(step.startTime), 1_700_000_000_000, 1);
      assert.approximately(toMilliseconds(step.endTime), 1_700_000_000_250, 1);
    });

    it("records a finished step up to now when no end time is given", async () => {
      const startup = new StartupTrace();
      const startedAt = currentTime() - 100;
      startup.recordStep("modules", startedAt);
      startup.end();

      const step = await getStepAsync("modules");
      assert.approximately(toMilliseconds(step.endTime), currentTime(), 50);
    });

    it("runs a step as a child of the startup span and returns its result", async () => {
      const startup = new StartupTrace();

      const result = await startup.stepAsync("database", async () => 42);
      startup.end();

      assert.equal(result, 42);
      const step = await getStepAsync("database");
      assertChildOf(step, await getRootAsync());
      assert.equal(step.status.code, SpanStatusCode.UNSET);
    });

    it("accepts a step that returns without a promise", async () => {
      const startup = new StartupTrace();

      assert.equal(await startup.stepAsync("cron jobs", () => "done"), "done");
      startup.end();
      await getStepAsync("cron jobs");
    });

    it("runs a step with no active span", async () => {
      const startup = new StartupTrace();

      const activeSpan = await trace.getTracer("test").startActiveSpan("caller", async (caller) => {
        const active = await startup.stepAsync("camera", async () => trace.getActiveSpan());
        caller.end();
        return active;
      });
      startup.end();

      assert.isUndefined(activeSpan);
    });

    it("marks the step and the startup failed when a step throws", async () => {
      const startup = new StartupTrace();

      const error = await startup
        .stepAsync("migrations", async () => {
          throw new Error("migration failed");
        })
        .catch((e: unknown) => e);

      assert.instanceOf(error, Error);
      assert.equal((error as Error).message, "migration failed");
      const step = await getStepAsync("migrations");
      const root = await getRootAsync();
      assert.equal(step.status.code, SpanStatusCode.ERROR);
      assert.equal(root.status.code, SpanStatusCode.ERROR);
      assert.equal(root.status.message, "migration failed");
      assert.isAtMost(toMilliseconds(step.endTime), toMilliseconds(root.endTime));
    });

    it("records the error of a failed startup", async () => {
      new StartupTrace().fail("database unreachable");

      const root = await getRootAsync();
      assert.equal(root.status.code, SpanStatusCode.ERROR);
      assert.equal(root.status.message, "database unreachable");
    });

    it("ends the startup span once", async () => {
      const startup = new StartupTrace();

      startup.end();
      startup.fail(new Error("too late"));
      startup.end();

      const root = await getRootAsync();
      assert.equal(root.status.code, SpanStatusCode.UNSET);
    });

    it("keeps the first failure when a failed startup fails again", async () => {
      const startup = new StartupTrace();

      startup.fail(new Error("first"));
      startup.fail(new Error("second"));

      assert.equal((await getRootAsync()).status.message, "first");
    });
  });
});
