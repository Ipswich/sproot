import { assert } from "chai";
import * as sinon from "sinon";
import { ExpressInstrumentation } from "@opentelemetry/instrumentation-express";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { NodeSDK } from "@opentelemetry/sdk-node";
import {
  createInstrumentations,
  createTelemetry,
  DEFAULT_SERVICE_NAME,
  getBaseResourceAttributes,
  isTelemetryEnabled,
  isUntracedRequest,
  startTelemetry,
} from "../Telemetry";

const ENDPOINT = "http://collector.invalid:4318";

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
    it("skips health checks and streams", () => {
      for (const url of [
        "/api/v2/ping",
        "/api/v2/ping/",
        "/api/v2/ping?ts=1",
        "/api/v2/system/logs/stream",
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
        "/api/v2/ping/extra",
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
    it("instruments HTTP, skipping untraced requests, Express, and PostgreSQL", () => {
      const instrumentations = createInstrumentations();

      assert.lengthOf(instrumentations, 3);
      const http = instrumentations[0] as HttpInstrumentation;
      assert.instanceOf(http, HttpInstrumentation);
      assert.strictEqual(http.getConfig().ignoreIncomingRequestHook, isUntracedRequest);
      assert.instanceOf(instrumentations[1], ExpressInstrumentation);
      assert.instanceOf(instrumentations[2], PgInstrumentation);
    });

    it("records only queries made inside a span, and never their parameter values", () => {
      const pg = createInstrumentations()[2] as PgInstrumentation;

      assert.isTrue(pg.getConfig().requireParentSpan);
      assert.notOk(pg.getConfig().enhancedDatabaseReporting);
    });

    it("creates the instrumentations disabled, so nothing is patched until the SDK starts", () => {
      for (const instrumentation of createInstrumentations()) {
        assert.isFalse(instrumentation.getConfig().enabled);
      }
    });
  });

  describe("createTelemetry", () => {
    it("returns undefined when telemetry is disabled", () => {
      assert.isUndefined(createTelemetry({ NODE_ENV: "development" }));
    });

    it("returns an SDK when telemetry is enabled", async () => {
      const sdk = createTelemetry({
        NODE_ENV: "development",
        OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
      });

      assert.instanceOf(sdk, NodeSDK);
      await sdk!.shutdown();
    });
  });

  describe("startTelemetry", () => {
    it("starts the SDK when telemetry is enabled", async () => {
      const start = sinon.stub(NodeSDK.prototype, "start");

      const sdk = startTelemetry({
        NODE_ENV: "development",
        OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
      });

      assert.instanceOf(sdk, NodeSDK);
      assert.isTrue(start.calledOnce);
      await sdk!.shutdown();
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
