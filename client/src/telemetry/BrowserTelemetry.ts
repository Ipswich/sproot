import { context, propagation, trace } from "@opentelemetry/api";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { registerInstrumentations } from "@opentelemetry/instrumentation";
import { DocumentLoadInstrumentation } from "@opentelemetry/instrumentation-document-load";
import { FetchInstrumentation } from "@opentelemetry/instrumentation-fetch";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  BatchSpanProcessor,
  StackContextManager,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import {
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
  ATTR_URL_PATH,
} from "@opentelemetry/semantic-conventions";
import {
  createDefaultSessionIdGenerator,
  createLocalStorageSessionStore,
  createSessionManager,
  createSessionSpanProcessor,
} from "@opentelemetry/web-common";
import { Metric, onCLS, onFCP, onINP, onLCP, onTTFB } from "web-vitals";
import { SprootTelemetryConfig, TRACES_PATH } from "./TelemetryConfig";

export const SERVICE_NAME = "sproot-client";
export const WEB_VITAL_SPAN = "browser.web_vital";

const SESSION_INACTIVITY_TIMEOUT_SECONDS = 30 * 60;
const SESSION_MAX_DURATION_SECONDS = 4 * 60 * 60;

function createResource(config: SprootTelemetryConfig) {
  const version = import.meta.env["VITE_VERSION"];
  return resourceFromAttributes({
    [ATTR_SERVICE_NAME]: SERVICE_NAME,
    ...(version ? { [ATTR_SERVICE_VERSION]: version } : {}),
    ...(config.environment
      ? { "deployment.environment.name": config.environment }
      : {}),
  });
}

/** Records each Web Vitals measurement as a span carrying its value and rating. */
function recordWebVitals(provider: TracerProvider): void {
  const tracer = provider.getTracer(SERVICE_NAME);
  const record = (metric: Metric) => {
    tracer
      .startSpan(WEB_VITAL_SPAN, {
        attributes: {
          "web_vital.name": metric.name,
          "web_vital.value": metric.value,
          "web_vital.rating": metric.rating,
          "web_vital.id": metric.id,
          "web_vital.navigation_type": metric.navigationType,
          [ATTR_URL_PATH]: window.location.pathname,
        },
      })
      .end();
    // LCP, CLS and INP are reported as the page is hidden, which can be after the processor's
    // own flush for that event.
    if (document.visibilityState === "hidden") {
      void provider.forceFlush();
    }
  };
  onLCP(record);
  onINP(record);
  onCLS(record);
  onFCP(record);
  onTTFB(record);
}

/**
 * Traces the page load and every `fetch`, passing trace context to the API so the gateway and
 * server join the same trace, and sends spans to the gateway's OTLP proxy.
 */
export async function startBrowserTelemetryAsync(
  config: SprootTelemetryConfig,
): Promise<void> {
  const sessionManager = createSessionManager({
    sessionIdGenerator: createDefaultSessionIdGenerator(),
    sessionStore: createLocalStorageSessionStore(),
    inactivityTimeout: SESSION_INACTIVITY_TIMEOUT_SECONDS,
    maxDuration: SESSION_MAX_DURATION_SECONDS,
  });
  await sessionManager.start();

  const provider = new TracerProvider({
    resource: createResource(config),
    spanProcessors: [
      createSessionSpanProcessor(sessionManager),
      new BatchSpanProcessor({
        exporter: new OTLPTraceExporter({
          url: new URL(TRACES_PATH, window.location.origin).href,
        }),
      }),
    ],
  });
  context.setGlobalContextManager(new StackContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);

  registerInstrumentations({
    tracerProvider: provider,
    instrumentations: [
      new DocumentLoadInstrumentation(),
      new FetchInstrumentation({
        ignoreUrls: [new RegExp(`${TRACES_PATH}$`)],
        clearTimingResources: true,
      }),
    ],
  });
  recordWebVitals(provider);
}
