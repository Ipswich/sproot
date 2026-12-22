import { describe, it, beforeEach, afterEach } from "mocha";
import { assert } from "chai";
import sinon from "sinon";
import { Request, Response } from "express";
import {
  clearAllImagesHandlerAsync,
  getLatestImageAsync,
  streamHandlerAsync,
  testHealthHandlerAsync,
  testLatestImageHandlerAsync,
  testStreamHandlerAsync,
} from "../handlers/CameraHandlers";
import { CameraManager } from "../../../../camera/CameraManager";
import { createCameraRequestHeaders } from "../../../../camera/CameraRequestHeaders";
import { PassThrough, Readable } from "stream";
import { SpanStatusCode } from "@opentelemetry/api";
import { InMemoryTelemetry } from "../../../../telemetry/test/InMemoryTelemetry";
import { CAMERA_STREAM_OPEN_SPAN, OPEN_STREAMS_METRIC } from "../../../../telemetry/Streams";

describe("CameraHandlers.ts", () => {
  let req: Request;
  let res: Response;
  let cameraManager: Partial<CameraManager>;
  let logger: { error: sinon.SinonStub; debug: sinon.SinonStub };
  let statusStub: sinon.SinonStub;
  let jsonSpy: sinon.SinonSpy;
  let sendSpy: sinon.SinonSpy;
  let setHeaderSpy: sinon.SinonSpy;

  beforeEach(() => {
    cameraManager = {
      clearAllImagesAsync: sinon.stub().resolves(true),
      getLatestImageAsync: sinon.stub().resolves(Buffer.from("image-data")),
      captureLatestImageAsync: sinon.stub().resolves(Buffer.from("fresh-image-data")),
    };
    logger = {
      error: sinon.stub(),
      debug: sinon.stub(),
    };
    jsonSpy = sinon.spy();
    sendSpy = sinon.spy(() => res);
    setHeaderSpy = sinon.spy();
    statusStub = sinon.stub().callsFake(() => ({ json: jsonSpy, send: sendSpy }));

    req = {
      app: {
        get: (key: string) => {
          if (key === "cameraManager") return cameraManager;
          if (key === "logger") return logger;
          return undefined;
        },
      },
      params: { cameraId: "1" },
      query: {},
      originalUrl: "/api/v2/camera/1/latest-image",
    } as unknown as Request;

    res = {
      status: statusStub,
      setHeader: setHeaderSpy,
      destroy: sinon.stub(),
      once: sinon.stub().callsFake((_event: string, callback: () => void) => {
        void callback;
        return res;
      }),
      locals: {
        defaultProperties: {
          timestamp: "2023-01-01T00:00:00Z",
          requestId: "1234",
        },
      },
    } as unknown as Response;
  });

  afterEach(() => {
    sinon.restore();
  });

  it("returns the latest image when available", async () => {
    await getLatestImageAsync(req, res);

    assert.isTrue(setHeaderSpy.calledOnceWithExactly("Content-Type", "image/jpeg"));
    assert.isTrue(statusStub.calledOnceWithExactly(200));
    assert.isTrue(sendSpy.calledOnceWithExactly(Buffer.from("image-data")));
  });

  it("returns 404 when no latest image exists", async () => {
    (cameraManager.getLatestImageAsync as sinon.SinonStub).resolves(null);

    await getLatestImageAsync(req, res);

    assert.isTrue(statusStub.calledOnceWithExactly(404));
  });

  it("returns 200 when all images are cleared", async () => {
    req.originalUrl = "/api/v2/camera/1/timelapse/images";

    await clearAllImagesHandlerAsync(req, res);

    assert.isTrue((cameraManager.clearAllImagesAsync as sinon.SinonStub).calledOnceWithExactly(1));
    assert.isTrue(statusStub.calledOnceWithExactly(200));
  });

  it("returns 400 for an invalid camera id", async () => {
    req.params = { cameraId: "nope" };

    await getLatestImageAsync(req, res);

    assert.isTrue(statusStub.calledOnceWithExactly(400));
  });

  it("captures a fresh latest image when requested", async () => {
    req.query = { captureNew: "true" };

    await getLatestImageAsync(req, res);

    assert.isTrue(
      (cameraManager.captureLatestImageAsync as sinon.SinonStub).calledOnceWithExactly(1),
    );
    assert.isTrue(sendSpy.calledOnceWithExactly(Buffer.from("fresh-image-data")));
  });

  it("captures a fresh latest image when request validation has coerced the flag to a boolean", async () => {
    req.query = { captureNew: true } as unknown as typeof req.query;

    await getLatestImageAsync(req, res);

    assert.isTrue(
      (cameraManager.captureLatestImageAsync as sinon.SinonStub).calledOnceWithExactly(1),
    );
  });

  it("returns the cached latest image when captureNew is false", async () => {
    req.query = { captureNew: false } as unknown as typeof req.query;

    await getLatestImageAsync(req, res);

    assert.isTrue((cameraManager.captureLatestImageAsync as sinon.SinonStub).notCalled);
  });

  it("returns 502 when fresh image capture fails", async () => {
    req.query = { captureNew: "1" };
    (cameraManager.captureLatestImageAsync as sinon.SinonStub).resolves(null);

    await getLatestImageAsync(req, res);

    assert.isTrue(statusStub.calledOnceWithExactly(502));
  });

  it("tests a latest image URL and returns the proxied image", async () => {
    req.params = {};
    req.query = { captureUrl: "http://camera:3002/capture" };
    req.originalUrl = "/api/v2/camera/test/latest-image";

    const fetchStub = sinon.stub(globalThis, "fetch").resolves({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "image/jpeg" }),
      body: Readable.toWeb(Readable.from([Buffer.from("proxy-image")])) as ReadableStream,
      arrayBuffer: async () => Buffer.from("proxy-image"),
    } as unknown as globalThis.Response);

    await testLatestImageHandlerAsync(req, res);

    assert.isTrue(
      fetchStub.calledOnceWithExactly("http://camera:3002/capture", {
        method: "GET",
        headers: createCameraRequestHeaders(),
      }),
    );
    assert.isTrue(setHeaderSpy.calledWithExactly("Content-Type", "image/jpeg"));
    assert.isTrue(sendSpy.calledOnceWithExactly(Buffer.from("proxy-image")));
  });

  it("rejects invalid latest image test URLs", async () => {
    req.params = {};
    req.query = { captureUrl: "ftp://camera" };
    req.originalUrl = "/api/v2/camera/test/latest-image";

    await testLatestImageHandlerAsync(req, res);

    assert.isTrue(statusStub.calledOnceWithExactly(400));
  });

  it("tests a health URL and returns status details", async () => {
    req.params = {};
    req.query = { healthUrl: "http://camera:3002/health" };
    req.originalUrl = "/api/v2/camera/test/health";

    const fetchStub = sinon.stub(globalThis, "fetch").resolves({
      ok: true,
      status: 200,
      statusText: "OK",
      headers: new Headers({ "content-type": "application/json" }),
      text: async () => '{"status":"ok"}',
    } as unknown as globalThis.Response);

    await testHealthHandlerAsync(req, res);

    assert.isTrue(
      fetchStub.calledOnceWithExactly("http://camera:3002/health", {
        method: "GET",
        headers: createCameraRequestHeaders(),
      }),
    );
    assert.isTrue(statusStub.calledOnceWithExactly(200));
    assert.isTrue(jsonSpy.calledOnce);
  });

  it("tests a stream URL and pipes the upstream response", async () => {
    req.params = {};
    req.query = { streamUrl: "http://camera:3002/stream.mjpg" };
    req.originalUrl = "/api/v2/camera/test/stream";

    const upstreamStream = new PassThrough();
    const fetchStub = sinon.stub(globalThis, "fetch").resolves({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "multipart/x-mixed-replace" }),
      body: Readable.toWeb(upstreamStream) as ReadableStream,
    } as unknown as globalThis.Response);

    await testStreamHandlerAsync(req, res);

    assert.isTrue(fetchStub.calledOnce);
    assert.equal(fetchStub.firstCall.args[0], "http://camera:3002/stream.mjpg");
    assert.deepEqual(fetchStub.firstCall.args[1], {
      method: "GET",
      headers: createCameraRequestHeaders(),
    });
  });

  describe("streamHandlerAsync", () => {
    let telemetry: InMemoryTelemetry;
    let streamResponse: PassThrough & {
      status: sinon.SinonStub;
      json: sinon.SinonSpy;
      setHeader: sinon.SinonSpy;
      headersSent: boolean;
      locals: Record<string, unknown>;
    };

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
      req.originalUrl = "/api/v2/camera/1/stream";
      streamResponse = Object.assign(new PassThrough(), {
        status: sinon.stub(),
        json: sinon.spy(),
        setHeader: sinon.spy(),
        headersSent: false,
        locals: res.locals,
      });
      streamResponse.status.returns(streamResponse);
    });

    afterEach(async () => {
      streamResponse.destroy();
      await telemetry.unregisterAsync();
    });

    async function getCameraStreamOpenSpanAsync() {
      const spans = await telemetry.getFinishedSpansAsync(CAMERA_STREAM_OPEN_SPAN);
      assert.lengthOf(spans, 1);
      return spans[0]!;
    }

    function getOpenStreamsAsync() {
      return telemetry.getSumValuesAsync(OPEN_STREAMS_METRIC, "sproot.stream.type");
    }

    it("pipes the upstream stream, records the setup span and counts the stream as open", async () => {
      const upstreamStream = new PassThrough();
      cameraManager.fetchStreamAsync = sinon.stub().resolves(
        new globalThis.Response(Readable.toWeb(upstreamStream) as ReadableStream, {
          status: 200,
          headers: { "content-type": "multipart/x-mixed-replace; boundary=FRAME" },
        }),
      );

      await streamHandlerAsync(req, streamResponse as unknown as Response);

      assert.isTrue(streamResponse.status.calledOnceWithExactly(200));
      assert.isTrue(
        streamResponse.setHeader.calledWith(
          "Content-Type",
          "multipart/x-mixed-replace; boundary=FRAME",
        ),
      );
      const span = await getCameraStreamOpenSpanAsync();
      assert.equal(span.attributes["sproot.camera.id"], 1);
      assert.equal(span.attributes["sproot.camera.upstream.status_code"], 200);
      assert.equal(span.status.code, SpanStatusCode.UNSET);
      assert.deepEqual(await getOpenStreamsAsync(), { camera: 1 });

      streamResponse.emit("close");
      assert.deepEqual(await getOpenStreamsAsync(), { camera: 0 });
    });

    it("returns 502 and marks the span as failed when the camera has no stream", async () => {
      cameraManager.fetchStreamAsync = sinon.stub().resolves(null);

      await streamHandlerAsync(req, streamResponse as unknown as Response);

      assert.isTrue(streamResponse.status.calledOnceWithExactly(502));
      const span = await getCameraStreamOpenSpanAsync();
      assert.equal(span.status.code, SpanStatusCode.ERROR);
      assert.equal(span.status.message, "Camera is disabled or has no stream URL");
      assert.notProperty(span.attributes, "sproot.camera.upstream.status_code");
      assert.deepEqual(logger.error.firstCall.args, [
        "StreamHandler: upstream stream not available",
        { "sproot.camera.handler": "StreamHandler", "sproot.camera.id": 1 },
      ]);
      assert.deepEqual(await getOpenStreamsAsync(), {});
    });

    it("returns 502 and records the upstream status when the upstream fails", async () => {
      cameraManager.fetchStreamAsync = sinon
        .stub()
        .resolves(new globalThis.Response("unavailable", { status: 503 }));

      await streamHandlerAsync(req, streamResponse as unknown as Response);

      assert.isTrue(streamResponse.status.calledOnceWithExactly(502));
      const span = await getCameraStreamOpenSpanAsync();
      assert.equal(span.attributes["sproot.camera.upstream.status_code"], 503);
      assert.equal(span.status.code, SpanStatusCode.ERROR);
      assert.equal(span.status.message, "Upstream responded with status 503");
      assert.deepEqual(logger.error.firstCall.args, [
        "StreamHandler: upstream stream not available",
        {
          "sproot.camera.handler": "StreamHandler",
          "sproot.camera.id": 1,
          "sproot.camera.upstream.status_code": 503,
        },
      ]);
      assert.deepEqual(await getOpenStreamsAsync(), {});
    });

    it("returns 502 and records the exception when the upstream cannot be reached", async () => {
      cameraManager.fetchStreamAsync = sinon.stub().rejects(new Error("connect ECONNREFUSED"));

      await streamHandlerAsync(req, streamResponse as unknown as Response);

      assert.isTrue(streamResponse.status.calledOnceWithExactly(502));
      assert.isTrue(logger.error.calledOnce);
      assert.isTrue(
        logger.error.calledWith("StreamHandler: failed to fetch upstream stream", {
          "sproot.camera.handler": "StreamHandler",
          "sproot.camera.id": 1,
          err: sinon.match.has("message", "connect ECONNREFUSED"),
        }),
      );
      const span = await getCameraStreamOpenSpanAsync();
      assert.equal(span.status.code, SpanStatusCode.ERROR);
      assert.equal(span.status.message, "connect ECONNREFUSED");
      assert.equal(span.events[0]!.name, "exception");
    });

    it("returns 400 without a span for an invalid camera id", async () => {
      req.params = { cameraId: "abc" };

      await streamHandlerAsync(req, streamResponse as unknown as Response);

      assert.isTrue(streamResponse.status.calledOnceWithExactly(400));
      assert.isEmpty(await telemetry.getFinishedSpansAsync(CAMERA_STREAM_OPEN_SPAN));
    });
  });
});
