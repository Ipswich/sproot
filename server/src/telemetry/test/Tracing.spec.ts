import { assert } from "chai";
import { context, SpanKind, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { Instrumentation } from "@opentelemetry/instrumentation";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import type { Express } from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";
import request from "supertest";
import addDefaultProperties from "../../api/v2/middleware/DefaultResponseProperties";
import { CAMERA_STREAM_OPEN_SPAN, withCameraStreamOpenSpanAsync } from "../Streams";
import { createInstrumentations } from "../Telemetry";

describe("Telemetry tracing", () => {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
  const contextManager = new AsyncLocalStorageContextManager();
  let instrumentations: Instrumentation[];
  let app: Express;

  before(() => {
    context.setGlobalContextManager(contextManager.enable());
    trace.setGlobalTracerProvider(provider);
    instrumentations = createInstrumentations();
    for (const instrumentation of instrumentations) {
      instrumentation.setTracerProvider(provider);
      instrumentation.enable();
    }

    // The require hook patches a module the next time it is required, and other specs may have
    // loaded these already, so both are required again after the instrumentations are enabled.
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- import() loads through the ESM loader, which the require hook does not see.
    require("http");
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- As above.
    const express = require("express") as typeof import("express");
    const { Router } = express;
    app = express();
    app.use("/api/v2/", addDefaultProperties);
    const sensorsRouter = Router();
    sensorsRouter.get("/:id", (req, res) => {
      res.json({ id: req.params["id"], ...res.locals["defaultProperties"] });
    });
    app.use("/api/v2/sensors", sensorsRouter);
    app.get("/api/v2/ping", (_req, res) => {
      res.json({ ...res.locals["defaultProperties"] });
    });
    app.get("/api/v2/camera/:cameraId/stream", async (_req, res) => {
      await withCameraStreamOpenSpanAsync(1, async () => {
        res.json({ ...res.locals["defaultProperties"] });
      });
    });
  });

  afterEach(() => {
    exporter.reset();
  });

  async function withListeningAppAsync(fn: (baseUrl: string) => Promise<void>): Promise<void> {
    const server: Server = await new Promise((resolve) => {
      const listening = app.listen(0, () => resolve(listening));
    });
    try {
      await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  after(async () => {
    for (const instrumentation of instrumentations) {
      instrumentation.disable();
    }
    trace.disable();
    await provider.shutdown();
    context.disable();
  });

  async function getServerSpansAsync() {
    await provider.forceFlush();
    return exporter.getFinishedSpans().filter((span) => span.kind === SpanKind.SERVER);
  }

  it("names the request span after the route template", async () => {
    await request(app).get("/api/v2/sensors/7").expect(200);

    const serverSpans = await getServerSpansAsync();
    assert.lengthOf(serverSpans, 1);
    assert.equal(serverSpans[0]!.name, "GET /api/v2/sensors/:id");
    assert.equal(serverSpans[0]!.attributes["http.route"], "/api/v2/sensors/:id");
  });

  it("records the Express handler as a child of the request span", async () => {
    await request(app).get("/api/v2/sensors/7").expect(200);

    const [serverSpan] = await getServerSpansAsync();
    const handlerSpan = exporter
      .getFinishedSpans()
      .find((span) => span.name === "request handler - /api/v2/sensors/:id");
    assert.exists(handlerSpan);
    assert.equal(handlerSpan!.spanContext().traceId, serverSpan!.spanContext().traceId);
  });

  it("returns the trace ID as the request ID", async () => {
    const response = await request(app).get("/api/v2/sensors/7").expect(200);

    const [serverSpan] = await getServerSpansAsync();
    assert.equal(response.body.requestId, serverSpan!.spanContext().traceId);
  });

  it("returns a random UUID as the request ID of an untraced request", async () => {
    const response = await request(app).get("/api/v2/camera/1/stream").expect(200);

    assert.match(
      response.body.requestId,
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it("traces health checks", async () => {
    const response = await request(app).get("/api/v2/ping").expect(200);

    const serverSpans = await getServerSpansAsync();
    assert.lengthOf(serverSpans, 1);
    assert.equal(serverSpans[0]!.name, "GET /api/v2/ping");
    assert.equal(response.body.requestId, serverSpans[0]!.spanContext().traceId);
  });

  it("does not trace camera streams", async () => {
    await request(app).get("/api/v2/camera/1/stream").expect(200);

    assert.isEmpty(await getServerSpansAsync());
  });

  it("records the camera stream setup span as its own trace", async () => {
    await request(app).get("/api/v2/camera/1/stream").expect(200);

    await provider.forceFlush();
    const spans = exporter
      .getFinishedSpans()
      .filter((span) => span.name === CAMERA_STREAM_OPEN_SPAN);
    assert.lengthOf(spans, 1);
    assert.isUndefined(spans[0]!.parentSpanContext);
  });

  it("records a fetch made inside a span as a client span under it", async () => {
    await withListeningAppAsync(async (baseUrl) => {
      await trace.getTracer("test").startActiveSpan("background work", async (span) => {
        await fetch(`${baseUrl}/api/v2/ping`);
        span.end();
      });
    });

    await provider.forceFlush();
    const spans = exporter.getFinishedSpans();
    const parent = spans.find((span) => span.name === "background work")!;
    const client = spans.find((span) => span.kind === SpanKind.CLIENT);
    assert.exists(client);
    assert.equal(client!.parentSpanContext?.spanId, parent.spanContext().spanId);
    assert.equal(client!.attributes["url.path"], "/api/v2/ping");
  });

  it("records no span for a fetch made outside a span", async () => {
    await withListeningAppAsync(async (baseUrl) => {
      await fetch(`${baseUrl}/api/v2/ping`);
    });

    await provider.forceFlush();
    const spans = exporter.getFinishedSpans();
    assert.isUndefined(spans.find((span) => span.kind === SpanKind.CLIENT));
    assert.exists(spans.find((span) => span.kind === SpanKind.SERVER));
  });
});
