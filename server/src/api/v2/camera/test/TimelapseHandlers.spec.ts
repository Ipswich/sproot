import { assert } from "chai";
import * as sinon from "sinon";
import express from "express";
import request from "supertest";
import { Readable } from "stream";
import winston from "winston";
import { CameraManager } from "../../../../camera/CameraManager";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { getTimelapseArchiveAsync } from "../handlers/TimelapseHandlers";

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
