import { Attributes, metrics, ROOT_CONTEXT, Span, SpanStatusCode, trace } from "@opentelemetry/api";

/** Instrumentation scope of the spans and metrics Sproot records itself. */
export const SPROOT_SCOPE_NAME = "sproot-server";

export const OPEN_STREAMS_METRIC = "sproot.streams.open";
export const CAMERA_STREAM_OPEN_SPAN = "camera.stream.open";

export type StreamType = "camera" | "log";

type ClosableResponse = { once(event: "close", listener: () => void): unknown };

/**
 * Counts a stream as open until its response closes. The instrument is looked up on each call so
 * that it binds to the meter provider registered when telemetry starts.
 */
export function trackOpenStream(response: ClosableResponse, type: StreamType): void {
  const openStreams = metrics.getMeter(SPROOT_SCOPE_NAME).createUpDownCounter(OPEN_STREAMS_METRIC, {
    description: "Streams currently open to clients.",
    unit: "{stream}",
  });
  const attributes: Attributes = { "sproot.stream.type": type };
  openStreams.add(1, attributes);
  response.once("close", () => openStreams.add(-1, attributes));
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
 * Runs `open` inside a span that covers connecting a client to a camera stream. The span ends when
 * `open` settles, not when the stream closes.
 *
 * Camera streams are untraced requests, which the HTTP instrumentation handles with tracing
 * suppressed in the active context. The span starts from the root context so that it is recorded,
 * as the root of its own trace.
 */
export async function withCameraStreamOpenSpanAsync(
  cameraId: number,
  open: (span: Span) => Promise<void>,
): Promise<void> {
  const tracer = trace.getTracer(SPROOT_SCOPE_NAME);
  await tracer.startActiveSpan(
    CAMERA_STREAM_OPEN_SPAN,
    { attributes: { "sproot.camera.id": cameraId } },
    ROOT_CONTEXT,
    async (span) => {
      try {
        await open(span);
      } catch (error) {
        recordSpanFailure(span, error);
        throw error;
      } finally {
        span.end();
      }
    },
  );
}
