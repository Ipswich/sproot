import { IncomingMessage } from "http";
import { Instrumentation } from "@opentelemetry/instrumentation";
import { ExpressInstrumentation } from "@opentelemetry/instrumentation-express";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";

export const DEFAULT_SERVICE_NAME = "sproot-server";

// Defined here because the semantic conventions package only exports it from its unstable entry point.
const ATTR_DEPLOYMENT_ENVIRONMENT_NAME = "deployment.environment.name";

/** Telemetry runs only when an OTLP endpoint is configured, and never under test. */
export function isTelemetryEnabled(env: NodeJS.ProcessEnv): boolean {
  if (env["NODE_ENV"]?.toLowerCase() === "test") {
    return false;
  }
  if (env["OTEL_SDK_DISABLED"]?.trim().toLowerCase() === "true") {
    return false;
  }
  return !!env["OTEL_EXPORTER_OTLP_ENDPOINT"]?.trim();
}

/**
 * Attributes describing this process. The SDK merges `OTEL_SERVICE_NAME` and
 * `OTEL_RESOURCE_ATTRIBUTES` over these, so the environment can override them.
 */
export function getBaseResourceAttributes(env: NodeJS.ProcessEnv): Record<string, string> {
  const attributes: Record<string, string> = { [ATTR_SERVICE_NAME]: DEFAULT_SERVICE_NAME };
  const environmentName = env["NODE_ENV"]?.trim();
  if (environmentName) {
    attributes[ATTR_DEPLOYMENT_ENVIRONMENT_NAME] = environmentName;
  }
  return attributes;
}

/** Health checks polled by the client, and streams that stay open for as long as a page does. */
const UNTRACED_PATHS = [
  /^\/api\/v2\/ping\/?$/,
  /^\/api\/v2\/system\/logs\/stream\/?$/,
  /^\/api\/v2\/camera\/[^/]+\/stream\/?$/,
];

export function isUntracedRequest(request: Pick<IncomingMessage, "url">): boolean {
  const path = (request.url ?? "").split("?")[0]!;
  return UNTRACED_PATHS.some((pattern) => pattern.test(path));
}

/** Created disabled; `NodeSDK.start()` enables them, so nothing is patched until telemetry starts. */
export function createInstrumentations(): Instrumentation[] {
  return [
    new HttpInstrumentation({ enabled: false, ignoreIncomingRequestHook: isUntracedRequest }),
    new ExpressInstrumentation({ enabled: false }),
    // Background jobs query the database outside of any request; without a parent span each of
    // those queries would become a trace of its own.
    new PgInstrumentation({ enabled: false, requireParentSpan: true }),
  ];
}

/**
 * Creates the OpenTelemetry SDK, or returns undefined when telemetry is off. Exporters, protocol
 * and endpoint come from the standard `OTEL_*` environment variables.
 */
export function createTelemetry(env: NodeJS.ProcessEnv = process.env): NodeSDK | undefined {
  if (!isTelemetryEnabled(env)) {
    return undefined;
  }
  return new NodeSDK({
    resource: resourceFromAttributes(getBaseResourceAttributes(env)),
    instrumentations: createInstrumentations(),
  });
}

export function startTelemetry(env: NodeJS.ProcessEnv = process.env): NodeSDK | undefined {
  const sdk = createTelemetry(env);
  sdk?.start();
  return sdk;
}
