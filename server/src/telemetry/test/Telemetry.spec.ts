import { assert } from "chai";
import * as sinon from "sinon";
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
  createTelemetry,
  DEFAULT_SERVICE_NAME,
  getBaseResourceAttributes,
  isTelemetryEnabled,
  isUntracedRequest,
  startTelemetry,
  Telemetry,
} from "../Telemetry";
import { InMemoryTelemetry } from "./InMemoryTelemetry";

const ENDPOINT = "http://collector.invalid:4318";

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
    it("sets the service version from SPROOT_VERSION", () => {
      assert.deepEqual(getBaseResourceAttributes({ SPROOT_VERSION: " 0.5.0 " }), {
        "service.name": DEFAULT_SERVICE_NAME,
        "service.version": "0.5.0",
      });
    });

    it("names the service and its deployment environment", () => {
      assert.deepEqual(getBaseResourceAttributes({ NODE_ENV: "production" }), {
        "service.name": DEFAULT_SERVICE_NAME,
        "deployment.environment.name": "production",
      });
    });

    it("leaves out the deployment environment when NODE_ENV is not set", () => {
      assert.deepEqual(getBaseResourceAttributes({}), { "service.name": DEFAULT_SERVICE_NAME });
      assert.deepEqual(getBaseResourceAttributes({ SPROOT_VERSION: "" }), {
        "service.name": DEFAULT_SERVICE_NAME,
      });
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

  describe("Telemetry", () => {
    it("starts the SDK, then process metrics", () => {
      const sdk = createStubSdk();
      const startProcessMetrics = sinon.stub(HostMetrics.prototype, "start");

      new Telemetry(sdk).start();

      assert.isTrue(sdk.start.calledOnce);
      assert.isTrue(startProcessMetrics.calledOnce);
      assert.isTrue(startProcessMetrics.calledAfter(sdk.start));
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
    it("starts the SDK when telemetry is enabled", async () => {
      const start = sinon.stub(NodeSDK.prototype, "start");
      sinon.stub(HostMetrics.prototype, "start");

      const telemetry = startTelemetry({
        NODE_ENV: "development",
        OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
      });

      assert.instanceOf(telemetry, Telemetry);
      assert.isTrue(start.calledOnce);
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
