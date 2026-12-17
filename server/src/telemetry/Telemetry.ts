import { IncomingMessage } from "http";
import { HostMetrics } from "@opentelemetry/host-metrics";
import { PrometheusExporter } from "@opentelemetry/exporter-prometheus";
import { Instrumentation } from "@opentelemetry/instrumentation";
import { ExpressInstrumentation } from "@opentelemetry/instrumentation-express";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { RuntimeNodeInstrumentation } from "@opentelemetry/instrumentation-runtime-node";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";
import { WinstonInstrumentation } from "@opentelemetry/instrumentation-winston";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";

export const DEFAULT_SERVICE_NAME = "sproot-server";
export const DEFAULT_PROMETHEUS_HOST = "localhost";
export const DEFAULT_PROMETHEUS_PORT = 9464;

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

/**
 * Streams that stay open for as long as a page does. Requests to these paths are neither traced
 * nor counted in the HTTP metrics.
 */
const UNTRACED_PATHS = [
  /^\/api\/v2\/system\/logs\/stream\/?$/,
  /^\/api\/v2\/camera\/[^/]+\/stream\/?$/,
];

export function isUntracedRequest(request: Pick<IncomingMessage, "url">): boolean {
  const path = (request.url ?? "").split("?")[0]!;
  return UNTRACED_PATHS.some((pattern) => pattern.test(path));
}

/**
 * Fetch instrumentation that records once the SDK enables it. UndiciInstrumentation checks
 * `enabled` in its config on each request, and its own `enable()` and `disable()` leave the config
 * unchanged.
 */
export class FetchInstrumentation extends UndiciInstrumentation {
  override enable(): void {
    this.setConfig({ ...this.getConfig(), enabled: true });
    super.enable();
  }

  override disable(): void {
    this.setConfig({ ...this.getConfig(), enabled: false });
    super.disable();
  }
}

/** Created disabled; `NodeSDK.start()` enables them, so nothing is patched until telemetry starts. */
export function createInstrumentations(): Instrumentation[] {
  return [
    new HttpInstrumentation({ enabled: false, ignoreIncomingRequestHook: isUntracedRequest }),
    new ExpressInstrumentation({ enabled: false }),
    // Background jobs query the database outside of any request; without a parent span each of
    // those queries would become a trace of its own.
    new PgInstrumentation({ enabled: false, requireParentSpan: true }),
    new RuntimeNodeInstrumentation({ enabled: false }),
    // Log records carry the active trace context to the logs SDK either way. Correlation would also
    // copy trace_id and span_id onto each winston record, where the live log stream would show them.
    new WinstonInstrumentation({ enabled: false, disableLogCorrelation: true }),
    // Camera image captures and health checks call fetch outside of any request, as often as every
    // second.
    new FetchInstrumentation({ enabled: false, requireParentforSpans: true }),
  ];
}

/** Host metrics groups to collect. The `system.*` groups are left to node-exporter. */
export const PROCESS_METRIC_GROUPS = ["process.cpu", "process.memory"];

/** Process CPU and memory metrics, on the meter provider registered when this is called. */
export function createProcessMetrics(): HostMetrics {
  return new HostMetrics({ metricGroups: PROCESS_METRIC_GROUPS });
}

export type MetricsServerResult = { url: string } | { error: unknown } | undefined;

/** The running SDK, and the Prometheus endpoint that serves its metrics when they are pulled. */
export class Telemetry {
  readonly #sdk: NodeSDK;
  readonly #prometheus: { exporter: PrometheusExporter; url: string } | undefined;
  #metricsServer: Promise<MetricsServerResult> = Promise.resolve(undefined);

  constructor(sdk: NodeSDK, prometheus?: { exporter: PrometheusExporter; url: string }) {
    this.#sdk = sdk;
    this.#prometheus = prometheus;
  }

  start(): void {
    this.#sdk.start();
    createProcessMetrics().start();
    const prometheus = this.#prometheus;
    if (prometheus) {
      this.#metricsServer = prometheus.exporter.startServer().then(
        () => ({ url: prometheus.url }),
        (error: unknown) => ({ error }),
      );
    }
  }

  /** Settles once the metrics server is listening or has failed to; never rejects. */
  getMetricsServerResultAsync(): Promise<MetricsServerResult> {
    return this.#metricsServer;
  }

  shutdown(): Promise<void> {
    return this.#sdk.shutdown();
  }
}

/**
 * Serves metrics for Prometheus to scrape, unless `OTEL_METRICS_EXPORTER` chooses other exporters,
 * which the SDK then creates itself. The server starts with `Telemetry.start()`, not here.
 */
export function createPrometheusExporter(
  env: NodeJS.ProcessEnv,
): { exporter: PrometheusExporter; url: string } | undefined {
  if (env["OTEL_METRICS_EXPORTER"]?.trim()) {
    return undefined;
  }
  const host = env["OTEL_EXPORTER_PROMETHEUS_HOST"]?.trim() || DEFAULT_PROMETHEUS_HOST;
  const port = Number(env["OTEL_EXPORTER_PROMETHEUS_PORT"]) || DEFAULT_PROMETHEUS_PORT;
  return {
    exporter: new PrometheusExporter({ host, port, preventServerStart: true }),
    url: `http://${host}:${port}/metrics`,
  };
}

/**
 * Creates the OpenTelemetry SDK, or returns undefined when telemetry is off. Exporters, protocol
 * and endpoint come from the standard `OTEL_*` environment variables.
 */
export function createTelemetry(env: NodeJS.ProcessEnv = process.env): Telemetry | undefined {
  if (!isTelemetryEnabled(env)) {
    return undefined;
  }
  const prometheus = createPrometheusExporter(env);
  const sdk = new NodeSDK({
    resource: resourceFromAttributes(getBaseResourceAttributes(env)),
    instrumentations: createInstrumentations(),
    ...(prometheus ? { metricReaders: [prometheus.exporter] } : {}),
  });
  return new Telemetry(sdk, prometheus);
}

export function startTelemetry(env: NodeJS.ProcessEnv = process.env): Telemetry | undefined {
  const telemetry = createTelemetry(env);
  telemetry?.start();
  return telemetry;
}
