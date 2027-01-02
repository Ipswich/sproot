import { assert } from "chai";
import { execFileSync } from "child_process";
import { once } from "events";
import { get as httpGet } from "http";
import sinon from "sinon";
import request from "supertest";
import { validateMiddlewareValues, validateRequestIdHeader } from "../utils";
import { app, server, baseUrl } from "../setup";
import fs from "fs";
import { PassThrough, Readable } from "stream";
import { ISprootDB } from "../../database/ISprootDB";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";
import { CameraManager } from "../../camera/CameraManager";
import { createCameraRequestHeaders } from "../../camera/CameraRequestHeaders";

describe("API Tests", function () {
  this.timeout(5000);

  describe("Camera Routes", async () => {
    const cameraSettingsKeys = [
      "id",
      "enabled",
      "name",
      "captureUrl",
      "streamUrl",
      "healthUrl",
      "latestImageRefreshIntervalSeconds",
      "timelapseEnabled",
      "imageRetentionDays",
      "imageRetentionSize",
      "timelapseInterval",
      "timelapseStartTime",
      "timelapseStartOffsetSeconds",
      "timelapseEndTime",
      "timelapseEndOffsetSeconds",
    ];
    describe("Collection", () => {
      describe("GET", () => {
        it("should return 200 and the configured cameras", async () => {
          const response = await request(server).get("/api/v2/camera").expect(200);

          validateMiddlewareValues(response);
          assert.isArray(response.body["content"].data);
          assert.isAtLeast(response.body["content"].data.length, 1);
          assert.containsAllKeys(response.body["content"].data[0], cameraSettingsKeys);
        });
      });

      describe("POST", () => {
        it("should return 201 and create a camera", async () => {
          const response = await request(server)
            .post("/api/v2/camera")
            .send({
              enabled: true,
              name: "API Test Camera",
              captureUrl: "http://camera:3002/capture",
              streamUrl: "http://camera:3002/stream.mjpg",
              healthUrl: "http://camera:3002/health",
              latestImageRefreshIntervalSeconds: 60,
              timelapseEnabled: false,
              imageRetentionDays: 7,
              imageRetentionSize: 1024,
              timelapseInterval: null,
              timelapseStartTime: null,
              timelapseStartOffsetSeconds: null,
              timelapseEndTime: null,
              timelapseEndOffsetSeconds: null,
            })
            .expect(201);

          validateMiddlewareValues(response);
          assert.containsAllKeys(response.body["content"].data, cameraSettingsKeys);
          assert.equal(response.body["content"].data.name, "API Test Camera");
        });
      });
    });

    describe("Settings", () => {
      describe("GET", () => {
        it("should return 200 and camera settings data", async () => {
          const response = await request(server).get("/api/v2/camera/1/settings").expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.deepEqual(content.data, {
            id: 1,
            enabled: false,
            name: "Pi Camera",
            captureUrl: "http://camera:3002/capture",
            streamUrl: "http://camera:3002/stream.mjpg",
            healthUrl: "http://camera:3002/health",
            latestImageRefreshIntervalSeconds: 60,
            imageRetentionDays: 90,
            imageRetentionSize: 5000,
            timelapseEnabled: false,
            timelapseInterval: 5,
            timelapseStartTime: null,
            timelapseEndTime: null,
            timelapseStartOffsetSeconds: null,
            timelapseEndOffsetSeconds: null,
          });
        });
      });

      describe("PATCH", () => {
        it("should return 200 and the updated settings", async function () {
          this.timeout(15000);
          assert.equal(app.get("cameraManager").cameraSettings[0].name, "Pi Camera");

          const updatedSettings = {
            enabled: true,
            name: "Updated Camera Name",
            captureUrl: "http://camera:3002/capture",
            streamUrl: "http://camera:3002/stream.mjpg",
            healthUrl: "http://camera:3002/health",
            latestImageRefreshIntervalSeconds: 15,
            timelapseEnabled: true,
            imageRetentionDays: 7,
            imageRetentionSize: 1024,
            timelapseInterval: 60,
            timelapseStartTime: "06:00",
            timelapseStartOffsetSeconds: null,
            timelapseEndTime: "18:00",
            timelapseEndOffsetSeconds: null,
          };

          const response = await request(server)
            .patch("/api/v2/camera/1/settings")
            .send(updatedSettings)
            .expect(200);

          const content = response.body["content"];
          validateMiddlewareValues(response);

          assert.containsAllKeys(content.data, cameraSettingsKeys);
          assert.equal(app.get("cameraManager").cameraSettings[0].name, "Updated Camera Name");
          assert.isNull(content.data.timelapseStartOffsetSeconds);
          assert.isNull(content.data.timelapseEndOffsetSeconds);
        });
      });

      describe("Settings left out", () => {
        const required = {
          enabled: false,
          name: "Partial Camera",
          streamUrl: "http://camera:3002/stream.mjpg",
          latestImageRefreshIntervalSeconds: 60,
          timelapseEnabled: false,
          imageRetentionDays: 7,
          imageRetentionSize: 1024,
        };

        it("should return what was saved, without unknown fields", async () => {
          const created = await request(server)
            .post("/api/v2/camera")
            .send({ ...required, healthUrl: "http://camera:3002/health", unknown: 1 })
            .expect(201);
          const { id } = created.body["content"].data;
          try {
            const saved = await request(server).get(`/api/v2/camera/${id}/settings`).expect(200);
            assert.deepEqual(created.body["content"].data, saved.body["content"].data);

            const updated = await request(server)
              .patch(`/api/v2/camera/${id}/settings`)
              .send({ ...required, name: "Renamed Camera", unknown: 1 })
              .expect(200);
            assert.deepEqual(updated.body["content"].data, {
              ...saved.body["content"].data,
              name: "Renamed Camera",
            });

            const single = await request(server)
              .patch(`/api/v2/camera/${id}/settings`)
              .send({ imageRetentionDays: 3 })
              .expect(200);
            validateMiddlewareValues(single);
            const expected = { ...updated.body["content"].data, imageRetentionDays: 3 };
            assert.deepEqual(single.body["content"].data, expected);
            const reread = await request(server).get(`/api/v2/camera/${id}/settings`).expect(200);
            assert.deepEqual(reread.body["content"].data, expected);

            const refused = await request(server)
              .patch(`/api/v2/camera/${id}/settings`)
              .send({ timelapseEnabled: true })
              .expect(400);
            assert.deepEqual(refused.body["error"]["details"], [
              "timelapseInterval is required when timelapseEnabled is true",
              "captureUrl is required when timelapseEnabled is true",
            ]);
          } finally {
            await request(server).delete(`/api/v2/camera/${id}`).expect(200);
          }
        });
      });

      describe("DELETE", () => {
        it("should return 200 and delete a camera", async () => {
          const createResponse = await request(server)
            .post("/api/v2/camera")
            .send({
              enabled: false,
              name: "Delete Me Camera",
              captureUrl: "http://camera:3002/capture",
              streamUrl: "",
              healthUrl: "",
              latestImageRefreshIntervalSeconds: 60,
              timelapseEnabled: false,
              imageRetentionDays: 7,
              imageRetentionSize: 1024,
              timelapseInterval: null,
              timelapseStartTime: null,
              timelapseStartOffsetSeconds: null,
              timelapseEndTime: null,
              timelapseEndOffsetSeconds: null,
            })
            .expect(201);

          const response = await request(server)
            .delete(`/api/v2/camera/${createResponse.body["content"].data.id}`)
            .expect(200);

          validateMiddlewareValues(response);
        });

        it("should remove the deleted camera's files", async () => {
          const settings = await request(server).get("/api/v2/camera/1/settings").expect(200);
          const { id: _id, ...camera } = settings.body["content"].data;
          const created = await request(server)
            .post("/api/v2/camera")
            .send({ ...camera, enabled: false, name: "Camera With Files" })
            .expect(201);
          const id = created.body["content"].data.id;
          await fs.promises.mkdir(`images/${id}/timelapse/2026-03-01`, { recursive: true });
          await fs.promises.writeFile(`images/${id}/timelapse/2026-03-01/a.jpg`, "image");

          await request(server).delete(`/api/v2/camera/${id}`).expect(200);

          const getLeftovers = () =>
            fs.readdirSync("images").filter((n) => n === `${id}` || n.startsWith(`deleted-${id}-`));
          for (let attempt = 0; attempt < 50 && getLeftovers().length > 0; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          assert.isEmpty(getLeftovers());
        });

        it("should return 404 for a camera that does not exist", async () => {
          await request(server).delete("/api/v2/camera/999999").expect(404);
          await request(server).delete("/api/v2/camera/1e6").expect(404);
        });
      });
    });

    describe("Database failures", () => {
      it("should return 503 for reading or deleting a camera", async () => {
        const cameraStub = sinon
          .stub((app.get(DI_KEYS.SprootDB) as ISprootDB).camera, "getByIdAsync")
          .rejects(new Error("down"));
        try {
          const read = await request(server).get("/api/v2/camera/999999/settings").expect(503);
          const deleted = await request(server).delete("/api/v2/camera/999999").expect(503);

          validateMiddlewareValues(read);
          validateMiddlewareValues(deleted);
          assert.deepEqual(read.body.error.details, ["Failed to retrieve camera settings: down"]);
          assert.deepEqual(deleted.body.error.details, ["Failed to delete camera: down"]);
        } finally {
          cameraStub.restore();
        }
      });
    });

    describe("Stream", () => {
      describe("GET", () => {
        it("should return 200 and a stream", async () => {
          const cameraManager = app.get("cameraManager") as CameraManager;
          const upstreamStream = new PassThrough();
          const fetchStreamStub = sinon.stub(cameraManager, "fetchStreamAsync").resolves(
            new Response(Readable.toWeb(upstreamStream) as ReadableStream, {
              status: 200,
              headers: {
                "content-type": "multipart/x-mixed-replace; boundary=FRAME",
              },
            }),
          );

          try {
            await new Promise<void>((resolve, reject) => {
              let settled = false;
              const req = httpGet(`${baseUrl}/api/v2/camera/1/stream`, (res) => {
                try {
                  assert.equal(res.statusCode, 200);
                  assert.equal(
                    res.headers["content-type"],
                    "multipart/x-mixed-replace; boundary=FRAME",
                  );
                } catch (error) {
                  clearTimeout(timeout);
                  settled = true;
                  req.destroy();
                  reject(error);
                  return;
                }

                res.once("data", () => {
                  if (settled) {
                    return;
                  }
                  settled = true;
                  clearTimeout(timeout);
                  req.destroy();
                  resolve();
                });
                res.once("error", (streamError: Error) => {
                  if (settled) {
                    return;
                  }
                  settled = true;
                  clearTimeout(timeout);
                  clearInterval(waitForUpstreamInterval);
                  req.destroy();
                  reject(streamError);
                });
              });
              const timeout = setTimeout(() => {
                if (settled) {
                  return;
                }
                settled = true;
                clearInterval(waitForUpstreamInterval);
                req.destroy();
                reject(new Error("Stream did not send data within timeout period"));
              }, 300);
              const waitForUpstreamInterval = setInterval(() => {
                if (settled) {
                  return;
                }

                clearInterval(waitForUpstreamInterval);
                upstreamStream.write(Buffer.from("test-stream-chunk"));
              }, 5);

              req.on("error", (err) => {
                if (
                  settled &&
                  (err.message.includes("aborted") || err.message.includes("socket hang up"))
                ) {
                  return;
                }
                if (!settled) {
                  settled = true;
                  clearTimeout(timeout);
                  clearInterval(waitForUpstreamInterval);
                  reject(err);
                }
              });
            });
          } finally {
            fetchStreamStub.restore();
            upstreamStream.destroy();
          }
        });
      });
    });
  });

  describe("Latest Image", () => {
    describe("GET", () => {
      it("should return 200 and the latest image", async () => {
        const response = await request(server).get("/api/v2/camera/1/latest-image").expect(200);
        validateRequestIdHeader(response);
        assert.equal(response.headers["content-type"], "image/jpeg");
        assert.isNotNull(response.body);
      });

      it("should return 200 when a fresh image capture is requested", async () => {
        const cameraManager = app.get("cameraManager") as CameraManager;
        const captureLatestImageAsyncStub = sinon
          .stub(cameraManager, "captureLatestImageAsync")
          .resolves(Buffer.from("fresh-image"));

        const response = await request(server)
          .get("/api/v2/camera/1/latest-image")
          .query({ captureNew: "true" })
          .expect(200);

        try {
          validateRequestIdHeader(response);
          assert.equal(response.headers["content-type"], "image/jpeg");
          assert.isTrue(captureLatestImageAsyncStub.calledOnceWithExactly(1));
        } finally {
          captureLatestImageAsyncStub.restore();
        }
      });
    });
  });

  describe("Camera URL Tests", () => {
    describe("Latest Image", () => {
      it("should return 200 for a valid capture URL", async () => {
        const fetchStub = sinon.stub(globalThis, "fetch").resolves(
          new Response(Buffer.from("test-image"), {
            status: 200,
            headers: {
              "content-type": "image/jpeg",
            },
          }),
        );

        const response = await request(server)
          .get("/api/v2/camera/test/latest-image")
          .query({ captureUrl: "http://camera:3002/capture" })
          .expect(200);

        try {
          validateRequestIdHeader(response);
          assert.equal(response.headers["content-type"], "image/jpeg");
          assert.isTrue(
            fetchStub.calledOnceWithExactly("http://camera:3002/capture", {
              method: "GET",
              headers: createCameraRequestHeaders(),
            }),
          );
        } finally {
          fetchStub.restore();
        }
      });
    });

    describe("Health", () => {
      it("should return 200 for a valid health URL", async () => {
        const fetchStub = sinon.stub(globalThis, "fetch").resolves(
          new Response(JSON.stringify({ status: "ok" }), {
            status: 200,
            headers: {
              "content-type": "application/json",
            },
          }),
        );

        const response = await request(server)
          .get("/api/v2/camera/test/health")
          .query({ healthUrl: "http://camera:3002/health" })
          .expect(200);

        try {
          validateMiddlewareValues(response);
          assert.isTrue(response.body["content"].data.ok);
          assert.equal(response.body["content"].data.statusCode, 200);
          assert.isTrue(
            fetchStub.calledOnceWithExactly("http://camera:3002/health", {
              method: "GET",
              headers: createCameraRequestHeaders(),
            }),
          );
        } finally {
          fetchStub.restore();
        }
      });
    });
  });

  describe("Timelapse", () => {
    describe("Archive", () => {
      describe("GET", () => {
        const archiveUrl = "/api/v2/camera/1/timelapse/archive";

        it("should return 200 and a tar of the images", async () => {
          const response = await request(server).get(archiveUrl).responseType("blob").expect(200);

          validateRequestIdHeader(response);
          assert.equal(response.headers["content-type"], "application/x-tar");
          const names = execFileSync("tar", ["-t"], { input: response.body as Buffer }).toString();
          assert.include(names, "./test-1.jpg");
          assert.include(names, "./test-2.jpg");
          assert.include(names, "./generate-timelapse.sh");
        });

        it("should remove images past the retention period before archiving", async () => {
          const createResponse = await request(server)
            .post("/api/v2/camera")
            .send({
              enabled: true,
              name: "Retention Camera",
              captureUrl: "http://127.0.0.1:9/capture",
              streamUrl: "http://127.0.0.1:9/stream",
              healthUrl: "http://127.0.0.1:9/health",
              latestImageRefreshIntervalSeconds: 60,
              timelapseEnabled: false,
              imageRetentionDays: 1,
              imageRetentionSize: 1024,
              timelapseInterval: null,
              timelapseStartTime: null,
              timelapseStartOffsetSeconds: null,
              timelapseEndTime: null,
              timelapseEndOffsetSeconds: null,
            })
            .expect(201);
          const cameraId = createResponse.body["content"].data.id as number;
          const directory = `images/${cameraId}/timelapse/2026-03-01`;
          const freshDirectory = `images/${cameraId}/timelapse/2026-03-02`;

          try {
            await fs.promises.mkdir(directory, { recursive: true });
            await fs.promises.mkdir(freshDirectory, { recursive: true });
            await fs.promises.writeFile(`${directory}/stale.jpg`, "stale");
            await fs.promises.writeFile(`${freshDirectory}/fresh.jpg`, "fresh");
            const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
            await fs.promises.utimes(`${directory}/stale.jpg`, twoDaysAgo, twoDaysAgo);

            const response = await request(server)
              .get(`/api/v2/camera/${cameraId}/timelapse/archive`)
              .responseType("blob")
              .expect(200);

            const names = execFileSync("tar", ["-t"], {
              input: response.body as Buffer,
            }).toString();
            assert.include(names, "./fresh.jpg");
            assert.notInclude(names, "./stale.jpg");
            assert.isFalse(fs.existsSync(directory));
          } finally {
            await request(server).delete(`/api/v2/camera/${cameraId}`).expect(200);
            await fs.promises.rm(`images/${cameraId}`, { recursive: true, force: true });
          }
        });

        it("should return 404 when no images are in the date range", async () => {
          const response = await request(server)
            .get(archiveUrl)
            .query({ from: "2001-01-01", to: "2001-01-31" })
            .expect(404);

          validateMiddlewareValues(response);
        });

        it("should return 400 for an invalid date range", async () => {
          await request(server).get(archiveUrl).query({ from: "yesterday" }).expect(400);
          await request(server)
            .get(archiveUrl)
            .query({ from: "2026-03-02", to: "2026-03-01" })
            .expect(400);
        });

        it("should return 409 for the archive and clearing images during a download", async () => {
          const cameraManager = app.get("cameraManager") as CameraManager;
          const archive = await cameraManager.openTimelapseArchiveAsync(1);
          assert.equal(archive.status, "ready");

          try {
            await request(server).get(archiveUrl).expect(409);
            await request(server).delete("/api/v2/camera/1/timelapse/images").expect(409);
          } finally {
            if (archive.status === "ready") {
              archive.stream.destroy();
              await once(archive.stream, "close");
            }
          }
        });

        it("should have moved images stored by earlier versions into days", () => {
          const entries = fs.readdirSync("images/1/timelapse");
          assert.isNotEmpty(entries);
          assert.isTrue(entries.every((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry)));
        });

        it("should have removed the archive stored by earlier versions", () => {
          assert.isFalse(fs.existsSync("images/1/archive/timelapse.tar"));
        });
      });
    });

    describe("Video", () => {
      describe("GET", () => {
        const videoUrl = "/api/v2/camera/1/timelapse/video";
        // Restoring every stub would also restore the hardware driver that the shared setup replaces.
        const sandbox = sinon.createSandbox();
        afterEach(() => sandbox.restore());

        function stubVideo() {
          return sandbox.stub(app.get("cameraManager") as CameraManager, "openTimelapseVideoAsync");
        }

        it("should return 200 and the video of the requested days", async () => {
          const openStub = stubVideo().resolves({
            status: "ready",
            stream: Readable.from([Buffer.from("video")]),
            bytes: 5,
            firstDay: "2026-03-01",
            lastDay: "2026-03-02",
          });

          const response = await request(server)
            .get(videoUrl)
            .query({ from: "2026-03-01", to: "2026-03-31" })
            .buffer()
            .expect(200)
            .expect("Content-Type", "video/mp4")
            .expect("Content-Length", "5")
            .expect(
              "Content-Disposition",
              "attachment; filename=timelapse_2026-03-01_2026-03-02.mp4",
            );

          validateRequestIdHeader(response);
          assert.isTrue(
            openStub.calledOnceWithExactly(1, { from: "2026-03-01", to: "2026-03-31" }),
          );
        });

        it("should return 404 when no day in the range has a video", async () => {
          const response = await request(server)
            .get(videoUrl)
            .query({ from: "1999-01-01", to: "1999-01-02" })
            .expect(404);
          validateMiddlewareValues(response);
        });

        it("should return 400 for an invalid camera or date range", async () => {
          await request(server).get("/api/v2/camera/zero/timelapse/video").expect(400);
          await request(server).get(videoUrl).query({ to: "2026-02-30" }).expect(400);
          await request(server)
            .get(videoUrl)
            .query({ from: "2026-03-02", to: "2026-03-01" })
            .expect(400);
        });

        it("should return 409 while a video is being prepared", async () => {
          stubVideo().resolves({ status: "busy" });
          await request(server).get(videoUrl).expect(409);
        });

        it("should return 500 when the video cannot be joined", async () => {
          stubVideo().rejects(new Error("ffmpeg exited with code 1"));
          const response = await request(server).get(videoUrl).expect(500);
          assert.deepEqual(response.body.error.details, ["Could not create the timelapse video"]);
        });
      });
    });

    describe("Days", () => {
      describe("GET", () => {
        const sandbox = sinon.createSandbox();
        afterEach(() => sandbox.restore());

        it("should return 200 and the days with images", async () => {
          const response = await request(server).get("/api/v2/camera/1/timelapse/days").expect(200);

          validateMiddlewareValues(response);
          const days = response.body["content"].data as { day: string; video: string }[];
          assert.isNotEmpty(days);
          for (const { day, video } of days) {
            assert.match(day, /^\d{4}-\d{2}-\d{2}$/);
            assert.include(["ready", "pending", "recording"], video);
          }
        });

        it("should return 400 for an invalid camera, and 404 for an unknown one", async () => {
          await request(server).get("/api/v2/camera/zero/timelapse/days").expect(400);
          await request(server).get("/api/v2/camera/999999/timelapse/days").expect(404);
        });

        it("should return 500 when the days cannot be read", async () => {
          sandbox
            .stub(app.get("cameraManager") as CameraManager, "getTimelapseDaysAsync")
            .rejects(new Error("unreadable"));
          await request(server).get("/api/v2/camera/1/timelapse/days").expect(500);
        });
      });
    });

    describe("Day video", () => {
      describe("GET", () => {
        const day = "2026-03-01";
        const dayVideoUrl = `/api/v2/camera/1/timelapse/days/${day}/video`;
        const imageDirectory = `images/1/timelapse/${day}`;
        const videoPath = `images/1/videos/${day}.mp4`;

        beforeEach(async () => {
          await fs.promises.mkdir(imageDirectory, { recursive: true });
          await fs.promises.mkdir("images/1/videos", { recursive: true });
          await fs.promises.writeFile(`${imageDirectory}/a.jpg`, "image");
          await fs.promises.writeFile(videoPath, "0123456789");
          const { mtime } = await fs.promises.stat(imageDirectory);
          await fs.promises.utimes(videoPath, mtime, mtime);
        });
        afterEach(async () => {
          await fs.promises.rm(imageDirectory, { recursive: true, force: true });
          await fs.promises.rm(videoPath, { force: true });
        });

        it("should return 200 and the video of the day", async () => {
          const response = await request(server)
            .get(dayVideoUrl)
            .expect(200)
            .expect("Content-Type", "video/mp4");

          validateRequestIdHeader(response);
          assert.equal((response.body as Buffer).toString(), "0123456789");
        });

        it("should return 206 and the requested part of the video", async () => {
          const response = await request(server)
            .get(dayVideoUrl)
            .set("Range", "bytes=0-3")
            .expect(206)
            .expect("Content-Range", "bytes 0-3/10");

          assert.equal((response.body as Buffer).toString(), "0123");
        });

        it("should return 416 when the requested part is outside the video", async () => {
          await request(server).get(dayVideoUrl).set("Range", "bytes=50-60").expect(416);
        });

        it("should return 400 for an invalid camera or day", async () => {
          await request(server).get(`/api/v2/camera/zero/timelapse/days/${day}/video`).expect(400);
          await request(server).get("/api/v2/camera/1/timelapse/days/2026-02-30/video").expect(400);
        });

        it("should return 404 for an unknown camera or a day without a video", async () => {
          await request(server)
            .get(`/api/v2/camera/999999/timelapse/days/${day}/video`)
            .expect(404);
          await request(server).get("/api/v2/camera/1/timelapse/days/1999-01-01/video").expect(404);
        });
      });
    });

    describe("Clear All Images", () => {
      describe("DELETE", () => {
        it("should return 200 and clear all timelapse images", async () => {
          let imageCount = await fs.promises.readdir("images/1/timelapse");
          assert.isAbove(imageCount.length, 0, "There should be images to clear for this test");
          const response = await request(server)
            .delete("/api/v2/camera/1/timelapse/images")
            .expect(200);
          validateMiddlewareValues(response);
          imageCount = await fs.promises.readdir("images/1/timelapse");
          assert.equal(imageCount.length, 0, "All images should be cleared");
          assert.equal(response.body["content"].data, "All images cleared successfully");
        });
      });
    });
  });
});
