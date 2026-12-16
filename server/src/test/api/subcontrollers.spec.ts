import { assert } from "chai";
import request from "supertest";
import { validateMiddlewareValues } from "../utils";
import { app, server } from "../setup";

describe("API Tests", function () {
  this.timeout(5000);

  describe("Subcontroller Routes", async () => {
    let createdSubcontrollerId: number;

    describe("GET", async () => {
      it("should return 200 and a record of subcontrollers", async () => {
        const response = await request(server).get("/api/v2/subcontrollers").expect(200);
        const data = response.body["content"].data;
        validateMiddlewareValues(response);

        assert.isArray(data.unrecognized);
        assert.isArray(data.recognized);
      });
    });

    describe("POST", async () => {
      it("should return a 204 and add a subcontroller to the database", async () => {
        let subcontrollers = await app.get("sprootDB").subcontrollers.getAllAsync();
        assert.isEmpty(subcontrollers);
        const response = await request(server)
          .post("/api/v2/subcontrollers")
          .send({
            name: "Test Device",
            hostName: "sproot-device-8af4.local",
          })
          .expect(201);
        createdSubcontrollerId = response.body["content"].data.id;

        subcontrollers = await app.get("sprootDB").subcontrollers.getAllAsync();
        assert.lengthOf(subcontrollers, 1);
        assert.equal(subcontrollers[0].id, createdSubcontrollerId);
        assert.equal(subcontrollers[0].name, "Test Device");
        assert.equal(subcontrollers[0].hostName, "sproot-device-8af4.local");
        assert.equal(subcontrollers[0].type, "ESP32");
        assert.isNull(subcontrollers[0].deviceKey);
        assert.isNull(subcontrollers[0].pendingDeviceKey);
        assert.isNull(subcontrollers[0].hotspotPassword);
      });

      it("should return 400 when fields are missing", async () => {
        const response = await request(server)
          .post("/api/v2/subcontrollers")
          .send({ name: "No Host Name" })
          .expect(400);
        validateMiddlewareValues(response);
      });
    });

    describe("POST esp32/adopt", async () => {
      it("should return 201 and create a subcontroller holding a pending key", async () => {
        const response = await request(server)
          .post("/api/v2/subcontrollers/esp32/adopt")
          .send({ hostName: "sproot-adopt-1", version: "1.0.0", protocol: 1, name: "Shed" })
          .expect(201);
        validateMiddlewareValues(response);
        const { id, key, apPassword } = response.body["content"].data;
        assert.match(key, /^[0-9a-f]{64}$/);
        assert.isString(apPassword);
        assert.isAtLeast(apPassword.length, 8);

        try {
          const created = (await app.get("sprootDB").subcontrollers.getAllAsync()).find(
            (device: { id: number }) => device.id === id,
          );
          assert.equal(created.name, "Shed");
          assert.equal(created.hostName, "sproot-adopt-1.local");
          assert.equal(created.type, "ESP32");
          assert.isNull(created.deviceKey);
          assert.equal(created.pendingDeviceKey, key);
          assert.equal(created.hotspotPassword, apPassword);

          const listed = await request(server).get("/api/v2/subcontrollers").expect(200);
          const recognized = listed.body["content"].data.recognized.find(
            (device: { id: number }) => device.id === id,
          );
          assert.notProperty(recognized, "deviceKey");
          assert.notProperty(recognized, "pendingDeviceKey");
          assert.notProperty(recognized, "hotspotPassword");
        } finally {
          await request(server).delete(`/api/v2/subcontrollers/${id}`).expect(200);
        }
      });

      it("should return 200 and give an adopted subcontroller a new pending key", async () => {
        const first = await request(server)
          .post("/api/v2/subcontrollers/esp32/adopt")
          .send({ hostName: "sproot-adopt-2", version: "1.0.0", protocol: 1 })
          .expect(201);
        const { id, key } = first.body["content"].data;

        try {
          await app.get("sprootDB").subcontrollers.promotePendingDeviceKeyAsync(id, key);
          const second = await request(server)
            .post("/api/v2/subcontrollers/esp32/adopt")
            .send({ hostName: "sproot-adopt-2.local", version: "1.0.1", protocol: 1 })
            .expect(200);
          validateMiddlewareValues(second);
          const readopted = second.body["content"].data;
          assert.equal(readopted.id, id);
          assert.notEqual(readopted.key, key);

          const devices = (await app.get("sprootDB").subcontrollers.getAllAsync()).filter(
            (device: { hostName: string }) => device.hostName === "sproot-adopt-2.local",
          );
          assert.lengthOf(devices, 1);
          assert.equal(devices[0].name, "sproot-adopt-2");
          assert.equal(devices[0].deviceKey, key);
          assert.equal(devices[0].pendingDeviceKey, readopted.key);
          assert.equal(devices[0].hotspotPassword, readopted.apPassword);
        } finally {
          await request(server).delete(`/api/v2/subcontrollers/${id}`).expect(200);
        }
      });

      it("should return 400 for invalid fields without creating a subcontroller", async () => {
        const before = (await app.get("sprootDB").subcontrollers.getAllAsync()).length;
        for (const body of [
          {},
          { hostName: "", version: "1.0.0", protocol: 1 },
          { hostName: "sproot-adopt-3", protocol: 1 },
          { hostName: "sproot-adopt-3", version: "1.0.0", protocol: 2 },
          { hostName: "sproot-adopt-3", version: "1.0.0", protocol: "1" },
        ]) {
          const response = await request(server)
            .post("/api/v2/subcontrollers/esp32/adopt")
            .send(body)
            .expect(400);
          validateMiddlewareValues(response);
        }
        assert.lengthOf(await app.get("sprootDB").subcontrollers.getAllAsync(), before);
      });
    });

    describe("GET connection-status", async () => {
      it("should return 200 and the connection status of the provided subcontroller", async () => {
        const response = await request(server)
          .get(`/api/v2/subcontrollers/${createdSubcontrollerId}/connection-status`)
          .expect(200);
        const data = response.body["content"].data;
        validateMiddlewareValues(response);

        assert.isFalse(data["online"]);
        assert.isUndefined(data["version"]);
        assert.equal(data["status"]["state"], "notAdopted");
      });

      it("should return 404 for a subcontroller that does not exist", async () => {
        const response = await request(server)
          .get("/api/v2/subcontrollers/999999/connection-status")
          .expect(404);
        validateMiddlewareValues(response);
      });
    });

    describe("GET hotspot-password", async () => {
      it("should return 200 and the hotspot password set at adoption", async () => {
        const adopted = await request(server)
          .post("/api/v2/subcontrollers/esp32/adopt")
          .send({ hostName: "sproot-hotspot-1", version: "1.0.0", protocol: 1 })
          .expect(201);
        const { id, apPassword } = adopted.body["content"].data;

        try {
          const response = await request(server)
            .get(`/api/v2/subcontrollers/${id}/hotspot-password`)
            .expect(200);
          validateMiddlewareValues(response);
          assert.deepEqual(response.body["content"].data, { hotspotPassword: apPassword });
        } finally {
          await request(server).delete(`/api/v2/subcontrollers/${id}`).expect(200);
        }
      });

      it("should return 200 and null for a subcontroller that has not been adopted", async () => {
        const response = await request(server)
          .get(`/api/v2/subcontrollers/${createdSubcontrollerId}/hotspot-password`)
          .expect(200);
        validateMiddlewareValues(response);
        assert.deepEqual(response.body["content"].data, { hotspotPassword: null });
      });

      it("should return 404 for a subcontroller that does not exist", async () => {
        const response = await request(server)
          .get("/api/v2/subcontrollers/999999/hotspot-password")
          .expect(404);
        validateMiddlewareValues(response);
      });

      it("should return 400 for an invalid id", async () => {
        const response = await request(server)
          .get("/api/v2/subcontrollers/abc/hotspot-password")
          .expect(400);
        validateMiddlewareValues(response);
      });
    });

    describe("PATCH", async () => {
      it("should return a 200 and update a subcontroller in the database", async () => {
        let subcontrollers = await app.get("sprootDB").subcontrollers.getAllAsync();
        assert.lengthOf(subcontrollers, 1);
        assert.equal(subcontrollers[0].name, "Test Device");

        const response = await request(server)
          .patch(`/api/v2/subcontrollers/${createdSubcontrollerId}`)
          .send({
            name: "Updated Test Device",
          })
          .expect(200);
        assert.notProperty(response.body["content"].data, "deviceKey");

        subcontrollers = await app.get("sprootDB").subcontrollers.getAllAsync();
        assert.lengthOf(subcontrollers, 1);
        assert.equal(subcontrollers[0].name, "Updated Test Device");
        assert.equal(subcontrollers[0].hostName, "sproot-device-8af4.local");
        assert.equal(subcontrollers[0].type, "ESP32");
      });

      it("should return 404 for a subcontroller that does not exist", async () => {
        await request(server)
          .patch("/api/v2/subcontrollers/999999")
          .send({ name: "Missing" })
          .expect(404);
      });
    });

    describe("DELETE", async () => {
      it("should return a 200 and delete a subcontroller from the database", async () => {
        let subcontrollers = await app.get("sprootDB").subcontrollers.getAllAsync();
        assert.lengthOf(subcontrollers, 1);

        await request(server)
          .delete(`/api/v2/subcontrollers/${createdSubcontrollerId}`)
          .expect(200);

        subcontrollers = await app.get("sprootDB").subcontrollers.getAllAsync();
        assert.lengthOf(subcontrollers, 0);
      });

      it("should return 404 for a subcontroller that does not exist", async () => {
        await request(server).delete("/api/v2/subcontrollers/999999").expect(404);
      });
    });

    describe("POST firmware/esp32/ota-update", async () => {
      it("should return 404 for a subcontroller that does not exist", async () => {
        await request(server)
          .post("/api/v2/subcontrollers/firmware/esp32/ota-update/999999")
          .expect(404);
      });

      it("should return 501 for an ESP32", async () => {
        const created = await request(server)
          .post("/api/v2/subcontrollers")
          .send({ name: "OTA Device", hostName: "sproot-ota.local" })
          .expect(201);
        const { id } = created.body["content"].data;
        try {
          const response = await request(server)
            .post(`/api/v2/subcontrollers/firmware/esp32/ota-update/${id}`)
            .expect(501);
          validateMiddlewareValues(response);
        } finally {
          await request(server).delete(`/api/v2/subcontrollers/${id}`).expect(200);
        }
      });
    });

    describe("Firmware Routes", async () => {
      describe("ESP32", async () => {
        describe("Manifest", async () => {
          describe("GET", async () => {
            it("should return 200 and firmware info", async () => {
              const response = await request(server)
                .get("/api/v2/subcontrollers/firmware/esp32/manifest")
                .expect(200);
              const data = response.body["content"].data;
              validateMiddlewareValues(response);

              assert.containsAllKeys(data, ["version", "path", "sha256"]);
            });
          });
        });
        describe("Bootloader", async () => {
          describe("GET", async () => {
            it("should return 200 and esp32 bootloader binary", async () => {
              const response = await request(server)
                .get("/api/v2/subcontrollers/firmware/esp32/bootloader")
                .expect(200);
              validateMiddlewareValues(response);

              assert.equal(response.headers["content-type"], "application/octet-stream");
              assert.isNotNull(response.body);
            });
          });
        });
        describe("Partitions", async () => {
          describe("GET", async () => {
            it("should return 200 and esp32 partition binary", async () => {
              const response = await request(server)
                .get("/api/v2/subcontrollers/firmware/esp32/partitions")
                .expect(200);
              validateMiddlewareValues(response);

              assert.equal(response.headers["content-type"], "application/octet-stream");
              assert.isNotNull(response.body);
            });
          });
        });
        describe("Binary", async () => {
          describe("GET", async () => {
            it("should return 200 and esp32 application binary", async () => {
              const response = await request(server)
                .get("/api/v2/subcontrollers/firmware/esp32/application")
                .expect(200);
              validateMiddlewareValues(response);

              assert.equal(response.headers["content-type"], "application/octet-stream");
              assert.isNotNull(response.body);
            });
          });
        });
        describe("Binary", async () => {
          describe("GET", async () => {
            it("should return 200 and esp32 firmware binary", async () => {
              const response = await request(server)
                .get("/api/v2/subcontrollers/firmware/esp32/binary")
                .expect(200);
              validateMiddlewareValues(response);

              assert.equal(response.headers["content-type"], "application/octet-stream");
              assert.isNotNull(response.body);
            });
          });
        });
      });
    });
  });
});
