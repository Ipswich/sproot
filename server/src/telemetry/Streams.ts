import { Attributes, metrics, Span } from "@opentelemetry/api";
import { SPROOT_SCOPE_NAME, withRootSpanAsync } from "./Spans";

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

/**
 * Runs `open` inside a span that covers connecting a client to a camera stream. The span ends when
 * `open` settles, not when the stream closes.
 *
 * Camera streams are untraced requests, which the HTTP instrumentation handles with tracing
 * suppressed in the active context. The span starts from the root context so that it is recorded,
 * as the root of its own trace.
 */
export function withCameraStreamOpenSpanAsync(
  cameraId: number,
  open: (span: Span) => Promise<void>,
): Promise<void> {
  return withRootSpanAsync(
    CAMERA_STREAM_OPEN_SPAN,
    { attributes: { "sproot.camera.id": cameraId } },
    open,
  );
}
