import { assert } from "chai";
import * as sinon from "sinon";
import { NodeSDK } from "@opentelemetry/sdk-node";
import {
  createTelemetry,
  DEFAULT_SERVICE_NAME,
  getBaseResourceAttributes,
  isTelemetryEnabled,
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
