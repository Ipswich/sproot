import { assert } from "chai";
import { SpanStatusCode } from "@opentelemetry/api";
import { ClientRequest, get as httpGet, IncomingMessage } from "http";
import sinon from "sinon";
import request from "supertest";
import { PassThrough, Readable } from "stream";
import { CameraManager } from "../camera/CameraManager";
import { CAMERA_STREAM_OPEN_SPAN, OPEN_STREAMS_METRIC } from "../telemetry/Streams";
import { InMemoryTelemetry } from "../telemetry/test/InMemoryTelemetry";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { app, baseUrl, server } from "./setup";

describe("Stream telemetry", function () {
  this.timeout(5000);
  let telemetry: InMemoryTelemetry;

  beforeEach(() => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
  });

  afterEach(async () => {
    sinon.restore();
    await telemetry.unregisterAsync();
  });

  function getOpenStreamsAsync(): Promise<Record<string, number>> {
    return telemetry.getSumValuesAsync(OPEN_STREAMS_METRIC, "sproot.stream.type");
  }

  function openStreamAsync(path: string): Promise<{ req: ClientRequest; res: IncomingMessage }> {
    return new Promise((resolve, reject) => {
      const req = httpGet(`${baseUrl}${path}`, (res) => resolve({ req, res }));
      req.on("error", reject);
    });
  }

  async function waitForOpenStreamsAsync(expected: Record<string, number>): Promise<void> {
    for (let attempt = 0; attempt < 50; attempt++) {
      const actual = await getOpenStreamsAsync();
      if (JSON.stringify(actual) === JSON.stringify(expected)) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.deepEqual(await getOpenStreamsAsync(), expected);
  }

  function stubCameraStream(response: globalThis.Response | null): void {
    const cameraManager = app.get(DI_KEYS.CameraManager) as CameraManager;
    sinon.stub(cameraManager, "fetchStreamAsync").resolves(response);
  }

  describe("GET /api/v2/camera/:cameraId/stream", () => {
    it("records the setup span and counts the stream as open until the client disconnects", async () => {
      const upstreamStream = new PassThrough();
      stubCameraStream(
        new Response(Readable.toWeb(upstreamStream) as ReadableStream, {
          status: 200,
          headers: { "content-type": "multipart/x-mixed-replace; boundary=FRAME" },
        }),
      );
      upstreamStream.write(Buffer.from("frame"));

      const { req, res } = await openStreamAsync("/api/v2/camera/1/stream");
      try {
        assert.equal(res.statusCode, 200);
        await waitForOpenStreamsAsync({ camera: 1 });

        const [span] = await telemetry.getFinishedSpansAsync(CAMERA_STREAM_OPEN_SPAN);
        assert.exists(span);
        assert.equal(span!.attributes["sproot.camera.id"], 1);
        assert.equal(span!.attributes["sproot.camera.upstream.status_code"], 200);
        assert.equal(span!.status.code, SpanStatusCode.UNSET);
      } finally {
        req.destroy();
        upstreamStream.destroy();
      }

      await waitForOpenStreamsAsync({ camera: 0 });
    });

    it("records a failed setup span and no open stream when the camera has no stream", async () => {
      stubCameraStream(null);

      await request(server).get("/api/v2/camera/1/stream").expect(502);

      const [span] = await telemetry.getFinishedSpansAsync(CAMERA_STREAM_OPEN_SPAN);
      assert.exists(span);
      assert.equal(span!.status.code, SpanStatusCode.ERROR);
      assert.equal(span!.status.message, "Camera is disabled or has no stream URL");
      assert.deepEqual(await getOpenStreamsAsync(), {});
    });

    it("records no setup span for an invalid camera id", async () => {
      await request(server).get("/api/v2/camera/abc/stream").expect(400);

      assert.isEmpty(await telemetry.getFinishedSpansAsync(CAMERA_STREAM_OPEN_SPAN));
    });
  });

  describe("GET /api/v2/system/logs/stream", () => {
    it("counts the log stream as open until the client disconnects", async () => {
      const { req, res } = await openStreamAsync("/api/v2/system/logs/stream");
      try {
        assert.equal(res.statusCode, 200);
        await waitForOpenStreamsAsync({ log: 1 });
      } finally {
        req.destroy();
      }

      await waitForOpenStreamsAsync({ log: 0 });
    });
  });
});
