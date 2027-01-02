import { assert } from "chai";
import { SpanStatusCode } from "@opentelemetry/api";
import setupAsync from "../program";
import { SERVER_STARTUP_SPAN, StartupTrace, startupStepSpanName } from "../telemetry/Startup";
import { InMemoryTelemetry } from "../telemetry/test/InMemoryTelemetry";

describe("Startup telemetry", function () {
  this.timeout(10000);
  const originalEnvironment = process.env;
  let telemetry: InMemoryTelemetry;

  beforeEach(() => {
    process.env = { ...originalEnvironment };
    telemetry = new InMemoryTelemetry();
    telemetry.register();
  });

  afterEach(async () => {
    process.env = originalEnvironment;
    await telemetry.unregisterAsync();
  });

  it("records each step up to a failed database connection, and the failure", async () => {
    // Port 1 refuses connections immediately.
    process.env["DATABASE_PORT"] = "1";

    const error = await setupAsync(new StartupTrace()).catch((e: unknown) => e);

    assert.instanceOf(error, Error);
    const spans = await telemetry.getAllFinishedSpansAsync();
    const root = spans.find((span) => span.name === SERVER_STARTUP_SPAN)!;
    assert.exists(root);
    assert.equal(root.status.code, SpanStatusCode.ERROR);
    const steps = spans
      .filter((span) => span.parentSpanContext?.spanId === root.spanContext().spanId)
      .sort((a, b) => a.startTime[0] - b.startTime[0] || a.startTime[1] - b.startTime[1]);
    assert.deepEqual(
      steps.map((step) => step.name),
      ["telemetry", "modules", "profiling", "admin extension updates"].map(startupStepSpanName),
    );
    assert.equal(steps.at(-1)!.status.code, SpanStatusCode.ERROR);
  });
});
