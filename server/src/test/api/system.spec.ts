import { assert } from "chai";
import { get as httpGet } from "http";
import sinon from "sinon";
import request from "supertest";
import { validateMiddlewareValues, validateRequestIdHeader } from "../utils";
import { app, server, baseUrl } from "../setup";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";
import type { ISprootDB } from "../../database/ISprootDB";
import type { ISystemRepository } from "../../database/repositories/system/ISystemRepository";
import { Backups } from "../../system/Backups";
import { SETTINGS } from "../../database/settings/SettingsSchema";

describe("API Tests", function () {
  this.timeout(5000);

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
  });

  describe("System Routes", async () => {
    describe("Status", async () => {
      describe("GET", async () => {
        it("should return 200 and system status", async () => {
          const response = await request(server).get("/api/v2/system/status").expect(200);
          validateMiddlewareValues(response);

          const data = response.body["content"].data;
          assert.equal(countLeafProperties(data), 13);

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
        });

        it("should return 503 when the database fails", async () => {
          const sizeStub = sinon
            .stub(app.get(DI_KEYS.SprootDB).system as ISystemRepository, "getDatabaseSizeAsync")
            .rejects(new Error("down"));
          try {
            const response = await request(server).get("/api/v2/system/status").expect(503);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body.error.details, [
              "Failed to retrieve system status: down",
            ]);
          } finally {
            sizeStub.restore();
          }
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

          it("should return 500 and say what failed when the list cannot be read", async () => {
            const listStub = sinon
              .stub(Backups, "getCompletedFileNamesAsync")
              .rejects(new Error("EACCES: permission denied"));
            try {
              const response = await request(server).get("/api/v2/system/backups").expect(500);
              validateMiddlewareValues(response);
              assert.deepEqual(response.body.error.details, [
                "Failed to list backups: EACCES: permission denied",
              ]);
            } finally {
              listStub.restore();
            }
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
      describe("restore", async () => {
        describe("POST", async () => {
          it("should return 400 for a file that is not a backup", async () => {
            const response = await request(server)
              .post("/api/v2/system/backups/restore")
              .set("Content-Type", "application/octet-stream")
              .send(Buffer.from("not a backup"))
              .expect(400);
            validateMiddlewareValues(response);
            assert.match(response.body["error"].details[0], /^Invalid backup file: /);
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

      it("should return every setting, as reading them does", async () => {
        const updated = await request(server)
          .patch("/api/v2/settings")
          .send({ "notifications.stale_after": "20 minutes" })
          .expect(200);
        const read = await request(server).get("/api/v2/settings").expect(200);

        assert.lengthOf(Object.keys(updated.body["content"].data), 11);
        assert.equal(updated.body["content"].data["notifications.stale_after"], "20 minutes");
        assert.deepEqual(updated.body["content"].data, read.body["content"].data);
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
        assert.equal(content.data["sensors.data_retention"], "45 days");
        assert.equal(content.data["outputs.data_retention"], "90 days");
      });

      it("should return 400 for unknown key", async () => {
        const response = await request(server)
          .patch("/api/v2/settings")
          .send({ "unknown.key": "value" })
          .expect(400);
        validateMiddlewareValues(response);
        assert.include(response.body.error.details[0], "Unknown field: unknown.key");
      });

      it("should return 400 for type mismatch", async () => {
        const response = await request(server)
          .patch("/api/v2/settings")
          .send({ "sensors.data_retention": 123 })
          .expect(400);
        validateMiddlewareValues(response);
        assert.include(response.body.error.details[0], "sensors.data_retention must be text");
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
        assert.include(response.body.error.details[0], "Request body must be an object");
      });

      it("should return 200 with empty body (no keys to update)", async () => {
        const response = await request(server).patch("/api/v2/settings").send({}).expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        const read = await request(server).get("/api/v2/settings").expect(200);
        assert.deepEqual(content.data, read.body["content"].data);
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

      it("should refuse an unknown duration unit and keep the saved setting", async () => {
        const sprootDB = app.get("sprootDB");
        const before = await sprootDB.settings.getAsync(SETTINGS.system.backup_retention);

        const response = await request(server)
          .patch("/api/v2/settings")
          .send({ "system.backup_retention": "5 bananas" })
          .expect(400);

        validateMiddlewareValues(response);
        assert.deepEqual(
          await sprootDB.settings.getAsync(SETTINGS.system.backup_retention),
          before,
        );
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
