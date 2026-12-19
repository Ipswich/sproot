import { assert } from "chai";
import { get as httpGet } from "http";
import sinon from "sinon";
import request from "supertest";
import { validateMiddlewareValues, validateRequestIdHeader } from "../utils";
import { app, server, baseUrl } from "../setup";
import fs from "fs";
import { PassThrough, Readable } from "stream";
import { CameraManager } from "../../camera/CameraManager";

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
            fetchStub.calledOnceWithExactly("http://camera:3002/capture", { method: "GET" }),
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
            fetchStub.calledOnceWithExactly("http://camera:3002/health", { method: "GET" }),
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
        it("should return 200 and the archive file", async () => {
          const response = await request(server)
            .get("/api/v2/camera/1/timelapse/archive")
            .expect(200);
          validateRequestIdHeader(response);
          assert.equal(response.headers["content-type"], "application/x-tar");
          assert.isNotNull(response.body);
        });
      });
    });

    describe("Regenerate", () => {
      describe("POST", () => {
        it("should return 202 and queue archive regeneration", async () => {
          const response = await request(server)
            .post("/api/v2/camera/1/timelapse/archive/regenerate")
            .expect(202);
          validateMiddlewareValues(response);
          assert.equal(response.body["content"].data, "Timelapse archive regeneration queued.");
        });
      });
    });

    describe("Status", async () => {
      describe("GET", async () => {
        it("should return 200 and the timelapse generation status", async () => {
          const response = await request(server)
            .get("/api/v2/camera/1/timelapse/archive/status")
            .expect(200);
          validateMiddlewareValues(response);
          assert.isBoolean(response.body["content"].data.isGenerating);
          assert.isNumber(response.body["content"].data.archiveProgress);
        });
      });
    });

    describe("Clear All Images", () => {
      describe("DELETE", () => {
        it("should return 200 and clear all timelapse images", async () => {
          let attempts = 0;
          while (
            (app.get("cameraManager") as CameraManager).getTimelapseArchiveProgress(1)
              .isGenerating &&
            attempts < 5
          ) {
            attempts++;
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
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
