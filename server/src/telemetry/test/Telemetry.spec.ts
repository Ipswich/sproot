import { assert } from "chai";
import { AddressInfo, createServer } from "net";
import * as sinon from "sinon";
import { PrometheusExporter } from "@opentelemetry/exporter-prometheus";
import { HostMetrics } from "@opentelemetry/host-metrics";
import { ExpressInstrumentation } from "@opentelemetry/instrumentation-express";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { RuntimeNodeInstrumentation } from "@opentelemetry/instrumentation-runtime-node";
import { WinstonInstrumentation } from "@opentelemetry/instrumentation-winston";
import { NodeSDK } from "@opentelemetry/sdk-node";
import {
  createInstrumentations,
  FetchInstrumentation,
  createProcessMetrics,
  createPrometheusExporter,
  createTelemetry,
  DEFAULT_PROMETHEUS_HOST,
  DEFAULT_PROMETHEUS_PORT,
  DEFAULT_SERVICE_NAME,
  getBaseResourceAttributes,
  isTelemetryEnabled,
  isUntracedRequest,
  startTelemetry,
  Telemetry,
} from "../Telemetry";
import { InMemoryTelemetry } from "./InMemoryTelemetry";

const ENDPOINT = "http://collector.invalid:4318";

async function getFreePortAsync(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function createStubSdk() {
  return {
    start: sinon.stub(),
    shutdown: sinon.stub().resolves(),
  } as unknown as NodeSDK & { start: sinon.SinonStub; shutdown: sinon.SinonStub };
}

describe("Telemetry", () => {
  afterEach(() => {
    sinon.restore();
  });

  describe("isTelemetryEnabled", () => {
    it("is enabled when an OTLP endpoint is set outside of test", () => {
      assert.isTrue(
        isTelemetryEnabled({ NODE_ENV: "development", OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT }),
      );
      assert.isTrue(isTelemetryEnabled({ OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT }));
    });

    it("is disabled when no OTLP endpoint is set", () => {
      assert.isFalse(isTelemetryEnabled({ NODE_ENV: "production" }));
      assert.isFalse(
        isTelemetryEnabled({ NODE_ENV: "production", OTEL_EXPORTER_OTLP_ENDPOINT: "  " }),
      );
    });

    it("is disabled under test even when an OTLP endpoint is set", () => {
      assert.isFalse(
        isTelemetryEnabled({ NODE_ENV: "test", OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT }),
      );
      assert.isFalse(
        isTelemetryEnabled({ NODE_ENV: "TEST", OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT }),
      );
    });

    it("is disabled when OTEL_SDK_DISABLED is true", () => {
      assert.isFalse(
        isTelemetryEnabled({ OTEL_SDK_DISABLED: "true", OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT }),
      );
      assert.isFalse(
        isTelemetryEnabled({ OTEL_SDK_DISABLED: " TRUE ", OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT }),
      );
    });

    it("stays enabled when OTEL_SDK_DISABLED is anything other than true", () => {
      assert.isTrue(
        isTelemetryEnabled({ OTEL_SDK_DISABLED: "false", OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT }),
      );
    });
  });

  describe("getBaseResourceAttributes", () => {
    it("names the service and its deployment environment", () => {
      assert.deepEqual(getBaseResourceAttributes({ NODE_ENV: "production" }), {
        "service.name": DEFAULT_SERVICE_NAME,
        "deployment.environment.name": "production",
      });
    });

    it("leaves out the deployment environment when NODE_ENV is not set", () => {
      assert.deepEqual(getBaseResourceAttributes({}), { "service.name": DEFAULT_SERVICE_NAME });
      assert.deepEqual(getBaseResourceAttributes({ NODE_ENV: " " }), {
        "service.name": DEFAULT_SERVICE_NAME,
      });
    });
  });

  describe("isUntracedRequest", () => {
    it("skips streams", () => {
      for (const url of [
        "/api/v2/system/logs/stream",
        "/api/v2/system/logs/stream/",
        "/api/v2/camera/1/stream",
        "/api/v2/camera/test/stream?token=abc",
      ]) {
        assert.isTrue(isUntracedRequest({ url }), url);
      }
    });

    it("traces every other request", () => {
      for (const url of [
        "/api/v2/sensors",
        "/api/v2/sensors/1",
        "/api/v2/system/logs",
        "/api/v2/camera/1/latest-image",
        "/api/v2/ping",
        "/api/v2/ping?ts=1",
        "/api/v2/camera/1/stream/extra",
      ]) {
        assert.isFalse(isUntracedRequest({ url }), url);
      }
    });

    it("traces a request without a URL", () => {
      assert.isFalse(isUntracedRequest({ url: undefined }));
    });
  });

  describe("createInstrumentations", () => {
    it("instruments HTTP, skipping untraced requests, Express, PostgreSQL, the runtime, winston and fetch", () => {
      const instrumentations = createInstrumentations();

      assert.lengthOf(instrumentations, 6);
      const http = instrumentations[0] as HttpInstrumentation;
      assert.instanceOf(http, HttpInstrumentation);
      assert.strictEqual(http.getConfig().ignoreIncomingRequestHook, isUntracedRequest);
      assert.instanceOf(instrumentations[1], ExpressInstrumentation);
      assert.instanceOf(instrumentations[2], PgInstrumentation);
      assert.instanceOf(instrumentations[3], RuntimeNodeInstrumentation);
      assert.instanceOf(instrumentations[4], WinstonInstrumentation);
      assert.instanceOf(instrumentations[5], FetchInstrumentation);
    });

    it("sends winston logs without adding trace fields to the winston records", () => {
      const winston = createInstrumentations()[4] as WinstonInstrumentation;

      assert.notOk(winston.getConfig().disableLogSending);
      assert.isTrue(winston.getConfig().disableLogCorrelation);
    });

    it("records only queries made inside a span, and never their parameter values", () => {
      const pg = createInstrumentations()[2] as PgInstrumentation;

      assert.isTrue(pg.getConfig().requireParentSpan);
      assert.notOk(pg.getConfig().enhancedDatabaseReporting);
    });

    it("records fetch calls only inside a span", () => {
      const undici = createInstrumentations()[5] as FetchInstrumentation;

      assert.isTrue(undici.getConfig().requireParentforSpans);
    });

    it("creates the instrumentations disabled, so nothing is patched until the SDK starts", () => {
      for (const instrumentation of createInstrumentations()) {
        assert.isFalse(instrumentation.getConfig().enabled);
      }
    });
  });

  describe("createProcessMetrics", () => {
    it("collects process CPU and memory, and leaves host metrics to node-exporter", async () => {
      const telemetry = new InMemoryTelemetry();
      telemetry.register();
      try {
        createProcessMetrics().start();

        const names = (await telemetry.getMetricsAsync()).map((metric) => metric.descriptor.name);

        assert.includeMembers(names, ["process.cpu.time", "process.memory.usage"]);
        assert.isTrue(names.every((name) => name.startsWith("process.")));
      } finally {
        await telemetry.unregisterAsync();
      }
    });
  });

  describe("createPrometheusExporter", () => {
    it("serves metrics on the default host and port", async () => {
      const prometheus = createPrometheusExporter({});

      assert.instanceOf(prometheus!.exporter, PrometheusExporter);
      assert.equal(
        prometheus!.url,
        `http://${DEFAULT_PROMETHEUS_HOST}:${DEFAULT_PROMETHEUS_PORT}/metrics`,
      );
      await prometheus!.exporter.shutdown();
    });

    it("uses the host and port from the environment", async () => {
      const prometheus = createPrometheusExporter({
        OTEL_EXPORTER_PROMETHEUS_HOST: "0.0.0.0",
        OTEL_EXPORTER_PROMETHEUS_PORT: "9999",
      });

      assert.equal(prometheus!.url, "http://0.0.0.0:9999/metrics");
      await prometheus!.exporter.shutdown();
    });

    it("falls back to the default port when the configured port is not a number", async () => {
      const prometheus = createPrometheusExporter({ OTEL_EXPORTER_PROMETHEUS_PORT: "metrics" });

      assert.equal(
        prometheus!.url,
        `http://${DEFAULT_PROMETHEUS_HOST}:${DEFAULT_PROMETHEUS_PORT}/metrics`,
      );
      await prometheus!.exporter.shutdown();
    });

    it("leaves metrics to the SDK when OTEL_METRICS_EXPORTER is set", () => {
      assert.isUndefined(createPrometheusExporter({ OTEL_METRICS_EXPORTER: "otlp" }));
    });
  });

  describe("Telemetry", () => {
    it("starts the SDK, process metrics and the metrics server, then reports where metrics are served", async () => {
      const sdk = createStubSdk();
      const prometheus = createPrometheusExporter({
        OTEL_EXPORTER_PROMETHEUS_HOST: "127.0.0.1",
        OTEL_EXPORTER_PROMETHEUS_PORT: String(await getFreePortAsync()),
      })!;
      const telemetry = new Telemetry(sdk, prometheus);
      const startProcessMetrics = sinon.stub(HostMetrics.prototype, "start");

      telemetry.start();
      const result = await telemetry.getMetricsServerResultAsync();

      try {
        assert.isTrue(sdk.start.calledOnce);
        assert.isTrue(startProcessMetrics.calledOnce);
        assert.isTrue(startProcessMetrics.calledAfter(sdk.start));
        assert.deepEqual(result, { url: prometheus.url });
        const response = await fetch(prometheus.url.replace("/metrics", "/not-metrics"));
        assert.equal(response.status, 404);
      } finally {
        await prometheus.exporter.shutdown();
      }
    });

    it("reports a metrics server that could not listen instead of throwing", async () => {
      const blocker = createServer();
      await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
      const { port } = blocker.address() as AddressInfo;
      const prometheus = createPrometheusExporter({
        OTEL_EXPORTER_PROMETHEUS_HOST: "127.0.0.1",
        OTEL_EXPORTER_PROMETHEUS_PORT: String(port),
      })!;
      const telemetry = new Telemetry(createStubSdk(), prometheus);

      try {
        telemetry.start();
        const result = await telemetry.getMetricsServerResultAsync();

        assert.exists(result);
        assert.property(result, "error");
      } finally {
        await new Promise((resolve) => blocker.close(resolve));
      }
    });

    it("reports no metrics server when metrics are not pulled", async () => {
      const telemetry = new Telemetry(createStubSdk());

      telemetry.start();

      assert.isUndefined(await telemetry.getMetricsServerResultAsync());
    });

    it("shuts the SDK down", async () => {
      const sdk = createStubSdk();

      await new Telemetry(sdk).shutdown();

      assert.isTrue(sdk.shutdown.calledOnce);
    });
  });

  describe("createTelemetry", () => {
    it("returns undefined when telemetry is disabled", () => {
      assert.isUndefined(createTelemetry({ NODE_ENV: "development" }));
    });

    it("returns telemetry when it is enabled", async () => {
      const telemetry = createTelemetry({
        NODE_ENV: "development",
        OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
      });

      assert.instanceOf(telemetry, Telemetry);
      await telemetry!.shutdown();
    });
  });

  describe("startTelemetry", () => {
    it("starts the SDK and the metrics server when telemetry is enabled", async () => {
      const start = sinon.stub(NodeSDK.prototype, "start");

      const telemetry = startTelemetry({
        NODE_ENV: "development",
        OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
        OTEL_EXPORTER_PROMETHEUS_HOST: "127.0.0.1",
        OTEL_EXPORTER_PROMETHEUS_PORT: String(await getFreePortAsync()),
      });

      assert.instanceOf(telemetry, Telemetry);
      assert.isTrue(start.calledOnce);
      assert.property(await telemetry!.getMetricsServerResultAsync(), "url");
      await telemetry!.shutdown();
    });

    it("starts nothing when telemetry is disabled", () => {
      const start = sinon.stub(NodeSDK.prototype, "start");

      assert.isUndefined(
        startTelemetry({ NODE_ENV: "test", OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT }),
      );
      assert.isTrue(start.notCalled);
    });
  });
});
