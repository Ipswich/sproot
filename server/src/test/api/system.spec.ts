import { assert } from "chai";
import { get as httpGet } from "http";
import sinon from "sinon";
import request from "supertest";
import { validateMiddlewareValues, validateRequestIdHeader, validationDetail } from "../utils";
import { app, server, baseUrl } from "../setup";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";
import type { ISprootDB } from "../../database/ISprootDB";
import type { ISystemRepository } from "../../database/repositories/system/ISystemRepository";
import { SETTINGS } from "../../database/settings/SettingsSchema";

describe("API Tests", function () {
  this.timeout(5000);

  // describe("Authentication Routes", async () => {
  //   before(() => {
  //     process.env["AUTHENTICATION_ENABLED"] = "true";
  //   });
  //   after(() => {
  //     process.env["AUTHENTICATION_ENABLED"] = "false";
  //   });
  //   describe("POST", async () => {
  //     it("should return 200 and a JWT for Bearer Authorization", async () => {
  //       const response = await request(server)
  //         .post("/api/v2/authenticate/token")
  //         .send({
  //           username: "testuser",
  //           password: "password",
  //         })
  //         .expect(200);
  //       const content = response.body["content"];
  //       validateMiddlewareValues(response);
  //       assert.containsAllKeys(content.data, ["token"]);
  //     });

  //     it("should return 200 and a csrf-token for cookie authorization", async () => {
  //       const response = await request(server)
  //         .post("/api/v2/authenticate/login")
  //         .send({
  //           username: "testuser",
  //           password: "password",
  //         })
  //         .expect(200);
  //       const content = response.body["content"];
  //       validateMiddlewareValues(response);
  //       assert.containsAllKeys(content.data, ["csrf-token"]);
  //     });
  //   });
  // });

  describe("Ping Routes", () => {
    describe("GET", () => {
      it("should return 200", async () => {
        const response = await request(server).get("/api/v2/ping").expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.deepEqual(content, { data: "pong" });
      });
    });
  });

  describe("Request ID", () => {
    it("sends the same request ID in the X-Request-Id header and the body", async () => {
      const response = await request(server).get("/api/v2/ping").expect(200);

      validateMiddlewareValues(response);
    });

    it("gives each request its own request ID", async () => {
      const first = await request(server).get("/api/v2/ping").expect(200);
      const second = await request(server).get("/api/v2/ping").expect(200);

      assert.notEqual(validateRequestIdHeader(first), validateRequestIdHeader(second));
    });

    it("sends the request ID on an error raised before the API middleware runs", async () => {
      const response = await request(server)
        .post("/api/v2/sensors")
        .set("Content-Type", "application/json")
        .send("{ not json")
        .expect(400);

      validateMiddlewareValues(response);
    });

    it("lets cross-origin clients read the X-Request-Id header", async () => {
      const response = await request(server)
        .get("/api/v2/ping")
        .set("Origin", "http://example.com")
        .expect(200);

      assert.equal(response.headers["access-control-expose-headers"], "X-Request-Id");
    });
  });

  describe("System Routes", async () => {
    describe("Status", async () => {
      describe("GET", async () => {
        it("should return 200 and system status", async () => {
          // Sometimes this test will happen too quickly for the previously called timelape generation
          // request to actuall generate a timelapse, causing this test to fail.
          let retryCount = 0;
          let timelapseCompletion = await request(server).get(
            "/api/v2/camera/1/timelapse/archive/status",
          );
          while (timelapseCompletion.body["content"].data.isGenerating && retryCount < 5) {
            try {
              await new Promise((resolve) => setTimeout(resolve, 100));
              timelapseCompletion = await request(server).get(
                "/api/v2/camera/1/timelapse/archive/status",
              );
            } catch (err) {
              // If the request fails, log the error and break the loop to avoid an infinite retry
              console.error("Error checking timelapse status:", err);
              break;
            }
            retryCount++;
          }
          const response = await request(server).get("/api/v2/system/status").expect(200);
          validateMiddlewareValues(response);

          const data = response.body["content"].data;
          assert.equal(countLeafProperties(data), 14);

          assert.isNumber(data.process.uptime);
          assert.isNumber(data.process.memoryUsage);
          assert.isNumber(data.process.heapUsage);
          assert.isNumber(data.process.cpuUsage);
          assert.isNumber(data.database.size);
          assert.isNumber(data.database.connectionsUsed);
          assert.isNumber(data.database.connectionsFree);
          assert.isNumber(data.database.pendingAcquires);
          assert.isNumber(data.database.pendingCreates);
          assert.isNumber(data.system.totalDiskSize);
          assert.isNumber(data.system.freeDiskSize);
          assert.isNumber(data.timelapse.directorySize);
          assert.isTrue(
            data.timelapse.lastArchiveGenerationDuration === null ||
              typeof data.timelapse.lastArchiveGenerationDuration === "number",
          );
        });
      });
    });
    describe("Backups", async () => {
      describe("list", async () => {
        describe("GET", async () => {
          it("should return 200 and a list of backups", async () => {
            const response = await request(server).get("/api/v2/system/backups").expect(200);
            const data = response.body["content"].data;
            validateMiddlewareValues(response);

            assert.isArray(data);
          });
        });
      });
      describe("create", async () => {
        describe("POST", async () => {
          it("should return 202 and queue a backup creation", async () => {
            const response = await request(server)
              .post("/api/v2/system/backups/create")
              .expect(202);
            const data = response.body["content"].data;
            validateMiddlewareValues(response);

            assert.equal(data, "Backup creation queued.");
          });

          it("should keep serving after a queued backup fails", async function () {
            this.timeout(60000);
            await waitForBackupToFinishAsync();
            const backupStub = sinon
              .stub(app.get(DI_KEYS.SprootDB).system as ISystemRepository, "backupDatabaseAsync")
              .rejects(new Error("disk full"));
            try {
              await request(server).post("/api/v2/system/backups/create").expect(202);
              await waitForBackupToFinishAsync();
              assert.isTrue(backupStub.calledOnce);
            } finally {
              backupStub.restore();
            }
          });

          async function waitForBackupToFinishAsync() {
            for (;;) {
              const response = await request(server)
                .get("/api/v2/system/backups/create/status")
                .expect(200);
              if (!response.body["content"].data.isGeneratingBackup) {
                return;
              }
              await new Promise((resolve) => setTimeout(resolve, 50));
            }
          }
        });
      });
      describe("status", async () => {
        describe("GET", async () => {
          it("should return 200 and the backup status", async () => {
            const response = await request(server)
              .get("/api/v2/system/backups/create/status")
              .expect(200);
            const data = response.body["content"].data;
            validateMiddlewareValues(response);

            assert.isBoolean(data.isGeneratingBackup);
          });
        });
      });
      describe("download", async () => {
        describe("GET", async () => {
          it("should return 200 and the backup file", async () => {
            let response = await request(server).get("/api/v2/system/backups").expect(200);
            const data = response.body["content"].data;
            validateMiddlewareValues(response);
            assert.isNotEmpty(data);

            response = await request(server)
              .get(`/api/v2/system/backups/download/${data[0]}`)
              .expect(200);
            validateRequestIdHeader(response);

            assert.equal(response.headers["content-type"], "application/octet-stream");
            assert.isString(response.headers["content-length"]);
            assert.isNotNull(response.body);
          });
        });
      });
    });
  });

  describe("Settings Routes", async () => {
    describe("GET", async () => {
      it("should return 200 with all 11 settings", async () => {
        const response = await request(server).get("/api/v2/settings").expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.isObject(content.data);
        assert.equal(Object.keys(content.data).length, 11);
        assert.exists(content.data["sensors.data_retention"]);
        assert.exists(content.data["outputs.data_retention"]);
        assert.exists(content.data["system.backup_retention"]);
        assert.strictEqual(content.data["system.log_debug"], false);
        assert.containsAllKeys(content.data, ["system.latitude", "system.longitude"]);
        assert.equal(content.data["notifications.stale_after"], "10 minutes");
        assert.equal(content.data["notifications.episode_retention"], "90 days");
        assert.equal(content.data["notifications.max_delivery_age"], "1 hour");
        assert.equal(content.data["notifications.temperature_unit"], "celsius");
        assert.isNull(content.data["notifications.heartbeat_url"]);
      });
    });

    describe("PATCH", async () => {
      it("should return 200 with updated settings", async () => {
        const response = await request(server)
          .patch("/api/v2/settings")
          .send({ "sensors.data_retention": "45 days" })
          .expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.equal(content.data["sensors.data_retention"], "45 days");
      });

      it("should return 200 with multiple updated settings", async () => {
        const response = await request(server)
          .patch("/api/v2/settings")
          .send({
            "sensors.data_retention": "45 days",
            "outputs.data_retention": "90 days",
          })
          .expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.equal(Object.keys(content.data).length, 2);
      });

      it("should return 400 for unknown key", async () => {
        const response = await request(server)
          .patch("/api/v2/settings")
          .send({ "unknown.key": "value" })
          .expect(400);
        validateMiddlewareValues(response);
        assert.include(
          response.body.error.details[0],
          validationDetail(
            "Unknown setting key: unknown.key",
            "/body/unknown.key must NOT have additional properties",
          ),
        );
      });

      it("should return 400 for type mismatch", async () => {
        const response = await request(server)
          .patch("/api/v2/settings")
          .send({ "sensors.data_retention": 123 })
          .expect(400);
        validateMiddlewareValues(response);
        assert.include(
          response.body.error.details[0],
          validationDetail(
            "expected string or null, got number",
            "/body/sensors.data_retention must be string",
          ),
        );
      });

      it("should accept boolean updates for system.log_debug", async () => {
        const response = await request(server)
          .patch("/api/v2/settings")
          .send({ "system.log_debug": true })
          .expect(200);

        validateMiddlewareValues(response);
        assert.strictEqual(response.body.content.data["system.log_debug"], true);
      });

      it("should set and clear notifications.heartbeat_url, and reject anything but an http URL", async () => {
        const set = await request(server)
          .patch("/api/v2/settings")
          .send({ "notifications.heartbeat_url": "https://hc-ping.com/check" })
          .expect(200);
        assert.equal(
          set.body.content.data["notifications.heartbeat_url"],
          "https://hc-ping.com/•••",
        );
        const read = await request(server).get("/api/v2/settings").expect(200);
        assert.equal(
          read.body.content.data["notifications.heartbeat_url"],
          "https://hc-ping.com/•••",
        );
        const sprootDB = app.get(DI_KEYS.SprootDB) as ISprootDB;
        assert.equal(
          await sprootDB.settings.getAsync(SETTINGS.notifications.heartbeat_url),
          "https://hc-ping.com/check",
        );

        const rejected = await request(server)
          .patch("/api/v2/settings")
          .send({ "notifications.heartbeat_url": "ftp://hc-ping.com/check" })
          .expect(400);
        validateMiddlewareValues(rejected);
        assert.deepEqual(rejected.body.error.details, [
          "notifications.heartbeat_url must be an http or https URL of at most 2048 characters, or null",
        ]);

        await request(server)
          .patch("/api/v2/settings")
          .send({ "notifications.heartbeat_url": "https://hc-ping.com/•••" })
          .expect(400);
        assert.equal(
          await sprootDB.settings.getAsync(SETTINGS.notifications.heartbeat_url),
          "https://hc-ping.com/check",
        );

        const cleared = await request(server)
          .patch("/api/v2/settings")
          .send({ "notifications.heartbeat_url": null })
          .expect(200);
        assert.isNull(cleared.body.content.data["notifications.heartbeat_url"]);
      });

      it("should reject a notifications.stale_after shorter than 1 minute", async () => {
        const rejected = await request(server)
          .patch("/api/v2/settings")
          .send({ "notifications.stale_after": "30 seconds" })
          .expect(400);
        validateMiddlewareValues(rejected);
        assert.deepEqual(rejected.body.error.details, [
          "notifications.stale_after must be at least 1 minute",
        ]);
        await request(server)
          .patch("/api/v2/settings")
          .send({ "notifications.stale_after": "10 minutes" })
          .expect(200);
      });

      it("should accept only celsius or fahrenheit for notifications.temperature_unit", async () => {
        await request(server)
          .patch("/api/v2/settings")
          .send({ "notifications.temperature_unit": "kelvin" })
          .expect(400);
        const set = await request(server)
          .patch("/api/v2/settings")
          .send({ "notifications.temperature_unit": "fahrenheit" })
          .expect(200);
        assert.equal(set.body.content.data["notifications.temperature_unit"], "fahrenheit");
        await request(server)
          .patch("/api/v2/settings")
          .send({ "notifications.temperature_unit": "celsius" })
          .expect(200);
      });

      it("should return 200 for null value", async () => {
        const response = await request(server)
          .patch("/api/v2/settings")
          .send({ "sensors.data_retention": null })
          .expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.equal(content.data["sensors.data_retention"], null);
      });

      it("should return 400 for invalid body (array)", async () => {
        const response = await request(server)
          .patch("/api/v2/settings")
          .send(["not", "an", "object"])
          .expect(400);
        validateMiddlewareValues(response);
        assert.include(
          response.body.error.details[0],
          validationDetail("Request body must be a JSON object", "/body must be object"),
        );
      });

      it("should return 200 with empty body (no keys to update)", async () => {
        const response = await request(server).patch("/api/v2/settings").send({}).expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.deepEqual(content.data, {});
      });

      it("should accept valid latitude and longitude settings", async () => {
        const response = await request(server)
          .patch("/api/v2/settings")
          .send({
            "system.latitude": "40.7128",
            "system.longitude": "-74.0060",
          })
          .expect(200);

        validateMiddlewareValues(response);
        assert.equal(response.body.content.data["system.latitude"], "40.7128");
        assert.equal(response.body.content.data["system.longitude"], "-74.0060");
      });

      it("should reject an out-of-range latitude", async () => {
        const response = await request(server)
          .patch("/api/v2/settings")
          .send({
            "system.latitude": "91",
          })
          .expect(400);

        validateMiddlewareValues(response);
        assert.include(response.body.error.details[0], "must be between -90 and 90");
      });
    });
  });

  describe("Log Stream Routes", () => {
    describe("GET /api/v2/system/logs/stream", () => {
      it("should return 200 with SSE headers", async () => {
        await new Promise<void>((resolve, reject) => {
          let settled = false;
          const req = httpGet(`${baseUrl}/api/v2/system/logs/stream`, (res) => {
            try {
              assert.equal(res.statusCode, 200);
              assert.equal(res.headers["content-type"], "text/event-stream; charset=utf-8");
              assert.equal(res.headers["cache-control"], "no-cache");
              assert.equal(res.headers["connection"], "keep-alive");
            } catch (error) {
              clearTimeout(timeout);
              settled = true;
              req.destroy();
              reject(error);
              return;
            }

            res.once("data", () => {
              if (settled) return;
              settled = true;
              clearTimeout(timeout);
              req.destroy();
              resolve();
            });
          });
          const timeout = setTimeout(() => {
            if (settled) return;
            settled = true;
            req.destroy();
            reject(new Error("Log stream did not respond within timeout period"));
          }, 300);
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
              reject(err);
            }
          });
        });
      });

      it("should send history events", async () => {
        const received: string[] = [];
        await new Promise<void>((resolve, reject) => {
          let settled = false;
          const req = httpGet(`${baseUrl}/api/v2/system/logs/stream`, (res) => {
            try {
              assert.equal(res.statusCode, 200);
            } catch (error) {
              clearTimeout(timeout);
              settled = true;
              req.destroy();
              reject(error);
              return;
            }

            res.on("data", (chunk: Buffer) => {
              const lines = chunk.toString().split("\n");
              for (const line of lines) {
                if (line.startsWith("data: ")) {
                  const payload = JSON.parse(line.slice(6));
                  received.push(payload.message);
                  if (settled) return;
                  settled = true;
                  clearTimeout(timeout);
                  req.destroy();
                  resolve();
                }
              }
            });
          });
          const timeout = setTimeout(() => {
            if (settled) return;
            settled = true;
            req.destroy();
            reject(new Error("Log stream did not send data within timeout period"));
          }, 300);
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
              reject(err);
            }
          });
        });

        // History events should have been sent
        assert.isAbove(received.length, 0, "Should have received history events");
      });
    });
  });
});

function countLeafProperties(obj: unknown): number {
  if (obj === null) return 1;

  if (typeof obj !== "object") {
    return 1;
  }

  let count = 0;
  for (const key in obj as Record<string, unknown>) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      count += countLeafProperties((obj as Record<string, unknown>)[key]);
    }
  }
  return count;
}
