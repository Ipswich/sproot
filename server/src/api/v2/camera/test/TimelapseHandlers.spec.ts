import { assert } from "chai";
import * as sinon from "sinon";
import express from "express";
import request from "supertest";
import { once } from "events";
import fs from "fs";
import { AddressInfo } from "net";
import os from "os";
import path from "path";
import { Readable } from "stream";
import winston from "winston";
import { CameraManager } from "../../../../camera/CameraManager";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { getTimelapseArchiveAsync, getTimelapseDayVideoAsync } from "../handlers/TimelapseHandlers";

describe("TimelapseHandlers", () => {
  let app: express.Express;
  let openArchive: sinon.SinonStub;

  beforeEach(() => {
    openArchive = sinon.stub();
    app = express();
    app.set(DI_KEYS.CameraManager, {
      openTimelapseArchiveAsync: openArchive,
    } as unknown as CameraManager);
    app.set(DI_KEYS.Logger, winston.createLogger({ silent: true }));
    app.get("/:cameraId/archive", getTimelapseArchiveAsync);
  });

  it("streams the archive as an unbuffered attachment", async () => {
    openArchive.resolves({ status: "ready", stream: Readable.from([Buffer.from("tar")]) });

    const response = await request(app).get("/1/archive").responseType("blob").expect(200);

    assert.isTrue(openArchive.calledOnceWithExactly(1, {}));
    assert.equal(response.headers["content-type"], "application/x-tar");
    assert.equal(response.headers["content-disposition"], "attachment; filename=timelapse.tar");
    assert.equal(response.headers["x-accel-buffering"], "no");
    assert.equal((response.body as Buffer).toString(), "tar");
  });

  it("passes on the date range", async () => {
    openArchive.resolves({ status: "empty" });

    await request(app).get("/2/archive?from=2026-03-01&to=2026-03-01").expect(404);

    assert.isTrue(openArchive.calledOnceWithExactly(2, { from: "2026-03-01", to: "2026-03-01" }));
  });

  for (const [query, detail] of [
    ["from=yesterday", "from must be a date in YYYY-MM-DD format"],
    ["to=2026-02-30", "to must be a date in YYYY-MM-DD format"],
    ["to=2026-13-01", "to must be a date in YYYY-MM-DD format"],
    ["from=2026-03-01&from=2026-03-02", "from must be a date in YYYY-MM-DD format"],
    ["from=2026-03-02&to=2026-03-01", "from must not be after to"],
  ]) {
    it(`returns 400 for ${query}`, async () => {
      const response = await request(app).get(`/1/archive?${query}`).expect(400);

      assert.deepEqual(response.body.error.details, [detail]);
      assert.isTrue(openArchive.notCalled);
    });
  }

  it("returns 400 for an invalid camera id", async () => {
    await request(app).get("/nope/archive").expect(400);
  });

  it("returns 404 when there are no images", async () => {
    openArchive.resolves({ status: "empty" });

    await request(app).get("/1/archive").expect(404);
  });

  it("returns 409 when the camera's images are in use", async () => {
    openArchive.resolves({ status: "busy" });

    await request(app).get("/1/archive").expect(409);
  });

  it("returns 500 when the archive cannot be started", async () => {
    openArchive.rejects(new Error("spawn nice ENOENT"));

    await request(app).get("/1/archive").expect(500);
  });

  it("drops the connection when the archive fails part way", async () => {
    const stream = Readable.from(
      (async function* () {
        yield Buffer.from("partial");
        throw new Error("tar failed");
      })(),
    );
    openArchive.resolves({ status: "ready", stream });

    const failure = await request(app)
      .get("/1/archive")
      .then(
        () => null,
        (e: Error) => e,
      );

    assert.instanceOf(failure, Error);
  });
});

describe("getTimelapseDayVideoAsync", () => {
  let app: express.Express;
  let getVideoPath: sinon.SinonStub;
  let directory: string;
  let videoPath: string;

  beforeEach(() => {
    // The images directory of a real installation can be below a hidden one.
    directory = fs.mkdtempSync(path.join(os.tmpdir(), ".timelapse-handlers-test-"));
    videoPath = path.join(directory, "2026-03-01.mp4");
    fs.writeFileSync(videoPath, "0123456789");
    getVideoPath = sinon.stub().resolves(videoPath);
    app = express();
    app.set(DI_KEYS.CameraManager, {
      getTimelapseDayVideoPathAsync: getVideoPath,
    } as unknown as CameraManager);
    app.set(DI_KEYS.Logger, winston.createLogger({ silent: true }));
    app.get("/:cameraId/days/:day/video", getTimelapseDayVideoAsync);
  });

  afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

  it("sends the day's video to be played, not saved", async () => {
    const response = await request(app).get("/2/days/2026-03-01/video").expect(200);

    assert.isTrue(getVideoPath.calledOnceWithExactly(2, "2026-03-01"));
    assert.equal(response.headers["content-type"], "video/mp4");
    assert.equal(response.headers["accept-ranges"], "bytes");
    assert.equal(response.headers["cache-control"], "private, no-cache");
    assert.isUndefined(response.headers["content-disposition"]);
    assert.equal((response.body as Buffer).toString(), "0123456789");
  });

  it("sends only the requested part of the video", async () => {
    const response = await request(app)
      .get("/1/days/2026-03-01/video")
      .set("Range", "bytes=2-4")
      .expect(206);

    assert.equal(response.headers["content-range"], "bytes 2-4/10");
    assert.equal((response.body as Buffer).toString(), "234");
  });

  for (const [url, detail] of [
    ["/nope/days/2026-03-01/video", "cameraId must be a positive integer"],
    ["/1/days/2026-02-30/video", "day must be a date in YYYY-MM-DD format"],
    ["/1/days/..%2F..%2Flatest/video", "day must be a date in YYYY-MM-DD format"],
  ] as const) {
    it(`returns 400 for ${url}`, async () => {
      const response = await request(app).get(url).expect(400);

      assert.deepEqual(response.body.error.details, [detail]);
      assert.isTrue(getVideoPath.notCalled);
    });
  }

  it("returns 404 when the day has no video", async () => {
    getVideoPath.resolves(null);

    await request(app).get("/1/days/2026-03-01/video").expect(404);
  });

  it("returns 404 when the video is removed before it is sent", async () => {
    fs.rmSync(videoPath);

    const response = await request(app).get("/1/days/2026-03-01/video").expect(404);

    assert.deepEqual(response.body.error.details, ["No timelapse video available for 2026-03-01"]);
  });

  it("returns 416 when the requested part is past the end of the video", async () => {
    const response = await request(app)
      .get("/1/days/2026-03-01/video")
      .set("Range", "bytes=50-60")
      .expect(416)
      .expect("Content-Type", /json/)
      .expect("Content-Range", "bytes */10");

    assert.deepEqual(response.body.error.details, ["The requested range is outside the video"]);
  });

  it("does not send the video again while it has not changed", async () => {
    const first = await request(app).get("/1/days/2026-03-01/video").expect(200);

    await request(app)
      .get("/1/days/2026-03-01/video")
      .set("If-None-Match", first.headers["etag"]!)
      .expect(304);
  });

  it("treats a player that stops part way as a normal end", async () => {
    fs.writeFileSync(videoPath, Buffer.alloc(32 * 1024 * 1024));
    const logger = winston.createLogger({ silent: true });
    const errors = sinon.spy(logger, "error");
    const ended = new Promise<void>((resolve) => {
      sinon.stub(logger, "debug").callsFake(() => {
        resolve();
        return logger;
      });
    });
    app.set(DI_KEYS.Logger, logger);
    const server = app.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const { port } = server.address() as AddressInfo;
      const player = new AbortController();
      const response = await fetch(`http://127.0.0.1:${port}/1/days/2026-03-01/video`, {
        signal: player.signal,
      });
      assert.equal(response.status, 200);
      player.abort();

      await ended;
      assert.isTrue(errors.notCalled);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it("returns 500 when the video cannot be looked up", async () => {
    getVideoPath.rejects(new Error("unreadable"));

    await request(app).get("/1/days/2026-03-01/video").expect(500);
  });
});
