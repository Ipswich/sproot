import { assert } from "chai";
import { SpanStatusCode } from "@opentelemetry/api";
import { EventEmitter } from "events";
import {
  CAMERA_STREAM_OPEN_SPAN,
  OPEN_STREAMS_METRIC,
  recordSpanFailure,
  SPROOT_SCOPE_NAME,
  trackOpenStream,
  withCameraStreamOpenSpanAsync,
} from "../Streams";
import { InMemoryTelemetry } from "./InMemoryTelemetry";

describe("Streams telemetry", () => {
  let telemetry: InMemoryTelemetry;

  beforeEach(() => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
  });

  afterEach(async () => {
    await telemetry.unregisterAsync();
  });

  function getOpenStreamsAsync() {
    return telemetry.getSumValuesAsync(OPEN_STREAMS_METRIC, "sproot.stream.type");
  }

  describe("trackOpenStream", () => {
    it("counts each stream type as open until its response closes", async () => {
      const firstCamera = new EventEmitter();
      const secondCamera = new EventEmitter();
      const log = new EventEmitter();

      trackOpenStream(firstCamera, "camera");
      trackOpenStream(secondCamera, "camera");
      trackOpenStream(log, "log");
      assert.deepEqual(await getOpenStreamsAsync(), { camera: 2, log: 1 });

      firstCamera.emit("close");
      log.emit("close");
      assert.deepEqual(await getOpenStreamsAsync(), { camera: 1, log: 0 });
    });

    it("counts a stream as closed only once", async () => {
      const response = new EventEmitter();

      trackOpenStream(response, "log");
      response.emit("close");
      response.emit("close");

      assert.deepEqual(await getOpenStreamsAsync(), { log: 0 });
    });
  });

  describe("withCameraStreamOpenSpanAsync", () => {
    it("records the camera ID on a span that ends when opening finishes", async () => {
      let spanIsActive = false;

      await withCameraStreamOpenSpanAsync(3, async (span) => {
        spanIsActive = span.isRecording();
      });

      const [span] = await telemetry.getFinishedSpansAsync(CAMERA_STREAM_OPEN_SPAN);
      assert.isTrue(spanIsActive);
      assert.exists(span);
      assert.equal(span!.instrumentationScope.name, SPROOT_SCOPE_NAME);
      assert.equal(span!.attributes["sproot.camera.id"], 3);
      assert.equal(span!.status.code, SpanStatusCode.UNSET);
    });

    it("marks the span as failed and rethrows when opening throws", async () => {
      const error = new Error("socket closed");

      try {
        await withCameraStreamOpenSpanAsync(3, async () => {
          throw error;
        });
        assert.fail("Expected the error to be rethrown");
      } catch (caught) {
        assert.strictEqual(caught, error);
      }

      const [span] = await telemetry.getFinishedSpansAsync(CAMERA_STREAM_OPEN_SPAN);
      assert.equal(span!.status.code, SpanStatusCode.ERROR);
      assert.equal(span!.status.message, "socket closed");
      assert.lengthOf(span!.events, 1);
      assert.equal(span!.events[0]!.name, "exception");
    });
  });

  describe("recordSpanFailure", () => {
    it("sets an error status without an exception event for a value that is not an Error", async () => {
      await withCameraStreamOpenSpanAsync(3, async (span) => {
        recordSpanFailure(span, "Upstream responded with status 503");
      });

      const [span] = await telemetry.getFinishedSpansAsync(CAMERA_STREAM_OPEN_SPAN);
      assert.equal(span!.status.code, SpanStatusCode.ERROR);
      assert.equal(span!.status.message, "Upstream responded with status 503");
      assert.isEmpty(span!.events);
    });
  });
});
