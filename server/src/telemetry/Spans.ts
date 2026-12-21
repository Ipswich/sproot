import {
  Attributes,
  context,
  Context,
  Link,
  ROOT_CONTEXT,
  Span,
  SpanKind,
  SpanStatusCode,
  trace,
} from "@opentelemetry/api";

/** Instrumentation scope of the spans and metrics Sproot records itself. */
export const SPROOT_SCOPE_NAME = "sproot-server";

export const OUTPUT_STATE_CHANGE_SPAN = "output.state.change";
export const ESP32_REQUEST_SPAN = "esp32.request";
export const ESP32_FIRMWARE_UPDATE_SPAN = "esp32.firmware.update";
export const CAMERA_TIMELAPSE_CAPTURE_SPAN = "camera.timelapse.capture";
export const CAMERA_TIMELAPSE_ENCODE_SPAN = "camera.timelapse.encode";
export const AUTOMATION_EVALUATION_SPAN = "automation.evaluation";
export const AUTOMATION_STATE_CHANGE_SPAN = "automation.state.change";
export const AUTOMATION_CONDITION_EVENT = "automation.condition";
export const AUTOMATION_OUTPUT_ACTION_SPAN = "automation.output_action";

/** Span name of one event bus handler handling an event. */
export function eventHandlerSpanName(eventType: string): string {
  return `event ${eventType}`;
}

/** Span name of one run of a cron job. */
export function cronRunSpanName(job: string): string {
  return `cron ${job}`;
}

type SpanOptions = { attributes?: Attributes; kind?: SpanKind; links?: Link[] };

/** The current time in milliseconds since the epoch, with the precision of `performance.now()`. */
export function epochMilliseconds(): number {
  return performance.timeOrigin + performance.now();
}

/** Marks the span as failed, recording the error as an exception event when it is one. */
export function recordSpanFailure(span: Span, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof Error) {
    span.recordException(error);
  }
  span.setStatus({ code: SpanStatusCode.ERROR, message });
}

/**
 * Runs `fn` with the root context active, so timers, sockets and listeners it creates do not
 * carry the caller's trace into work that outlives it.
 */
export function detachFromTrace<T>(fn: () => T): T {
  return context.with(ROOT_CONTEXT, fn);
}

/** A link to the active span, for work that starts its own trace but was caused by this one. */
export function linkToActiveSpan(): Link[] {
  const spanContext = trace.getActiveSpan()?.spanContext();
  return spanContext && trace.isSpanContextValid(spanContext) ? [{ context: spanContext }] : [];
}

/**
 * Runs `fn` inside a new span started from `parent`, marks the span failed when `fn` throws, and
 * ends it when `fn` settles.
 */
async function runInSpanAsync<T>(
  name: string,
  options: SpanOptions,
  parent: Context,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  const tracer = trace.getTracer(SPROOT_SCOPE_NAME);
  return tracer.startActiveSpan(name, options, parent, async (span) => {
    try {
      return await fn(span);
    } catch (error) {
      recordSpanFailure(span, error);
      throw error;
    } finally {
      span.end();
    }
  });
}

/** Runs `fn` as the root span of a new trace. */
export function withRootSpanAsync<T>(
  name: string,
  options: SpanOptions,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  return runInSpanAsync(name, options, ROOT_CONTEXT, fn);
}

/**
 * Starts the root span of a new trace without making it active, for long work whose own steps
 * should not each record a span. The caller ends it.
 */
export function startRootSpan(name: string, options: SpanOptions): Span {
  return trace.getTracer(SPROOT_SCOPE_NAME).startSpan(name, options, ROOT_CONTEXT);
}

/** Runs `fn` in a child of the active span, or as the root of a new trace when none is active. */
export function withSpanAsync<T>(
  name: string,
  options: SpanOptions,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  return runInSpanAsync(name, options, context.active(), fn);
}

/** Runs `fn` in a child of the active span, or without a span when none is active. */
export function withChildSpanAsync<T>(
  name: string,
  options: SpanOptions,
  fn: (span: Span | undefined) => Promise<T>,
): Promise<T> {
  if (!trace.getActiveSpan()?.isRecording()) {
    return fn(undefined);
  }
  return runInSpanAsync(name, options, context.active(), fn);
}
