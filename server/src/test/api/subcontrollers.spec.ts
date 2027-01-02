import { assert } from "chai";
import request from "supertest";
import { validateMiddlewareValues, validateRequestIdHeader } from "../utils";
import { app, server } from "../setup";
import sinon from "sinon";
import { createHash } from "node:crypto";
import { Knex } from "knex";
import { encrypt } from "../../utils/Crypto";
import { FakeDevice } from "../../esp32/test/FakeDevice";
import { ESP32ConnectionRegistry } from "../../esp32/ESP32ConnectionRegistry";
import { SensorList } from "../../sensors/list/SensorList";
import { OutputList } from "../../outputs/list/OutputList";
import { MdnsService } from "../../system/MdnsService";
import { FirmwareManager } from "../../system/FirmwareManager";
import { ISprootDB } from "../../database/ISprootDB";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";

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

      it("should list the addresses of an unrecognized subcontroller, even a single one", async () => {
        const mdnsService = app.get(DI_KEYS.MdnsService) as MdnsService;
        const devices = [
          { name: "one", hostName: "sproot-aaaaaa.local", address: ["192.0.2.1"] },
          { name: "two", hostName: "sproot-bbbbbb.local", address: ["192.0.2.2", "fe80::1"] },
        ];
        const stub = sinon.stub(mdnsService, "devices").get(() => devices);
        try {
          const response = await request(server).get("/api/v2/subcontrollers").expect(200);
          assert.deepEqual(response.body["content"].data.unrecognized, devices);
        } finally {
          stub.restore();
        }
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
        const listed = await request(server).get("/api/v2/subcontrollers").expect(200);
        assert.deepEqual(listed.body["content"].data.recognized, [response.body["content"].data]);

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
          assert.isNull(created.hotspotPassword);
          assert.equal(created.pendingHotspotPassword, apPassword);

          const listed = await request(server).get("/api/v2/subcontrollers").expect(200);
          const recognized = listed.body["content"].data.recognized.find(
            (device: { id: number }) => device.id === id,
          );
          assert.notProperty(recognized, "deviceKey");
          assert.notProperty(recognized, "pendingDeviceKey");
          assert.notProperty(recognized, "hotspotPassword");
          assert.notProperty(recognized, "pendingHotspotPassword");
        } finally {
          await request(server).delete(`/api/v2/subcontrollers/${id}`).expect(200);
        }
      });

      it("should return 200 and give an adopted subcontroller a new pending key", async () => {
        const first = await request(server)
          .post("/api/v2/subcontrollers/esp32/adopt")
          .send({ hostName: "sproot-adopt-2", version: "1.0.0", protocol: 1 })
          .expect(201);
        const { id, key, apPassword } = first.body["content"].data;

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
          assert.equal(
            devices[0].hotspotPassword,
            apPassword,
            "the device keeps its hotspot password until it accepts the new one",
          );
          assert.equal(devices[0].pendingHotspotPassword, readopted.apPassword);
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

    describe("keys encrypted with another ENCRYPTION_KEY", async () => {
      it("should load as not adopted and allow the device to be set up again", async () => {
        const setup = { hostName: "sproot-unreadable-1", version: "1.0.0", protocol: 1 };
        const adopted = await request(server)
          .post("/api/v2/subcontrollers/esp32/adopt")
          .send(setup)
          .expect(201);
        const { id } = adopted.body["content"].data;

        try {
          const knex = app.get(DI_KEYS.KnexConnection) as Knex;
          await knex("subcontrollers")
            .where("id", id)
            .update({
              deviceKey: encrypt("ab".repeat(32), "another secret"),
              pendingDeviceKey: encrypt("cd".repeat(32), "another secret"),
              hotspotPassword: encrypt("old-pass", "another secret"),
              pendingHotspotPassword: encrypt("new-pass", "another secret"),
            });

          await (app.get(DI_KEYS.SensorList) as SensorList).regenerateAsync();
          await (app.get(DI_KEYS.OutputList) as OutputList).regenerateAsync();
          await (app.get(DI_KEYS.ESP32Connections) as ESP32ConnectionRegistry).rebuildAsync(id);

          const status = await request(server)
            .get(`/api/v2/subcontrollers/${id}/connection-status`)
            .expect(200);
          assert.equal(status.body["content"].data["status"]["state"], "notAdopted");
          const password = await request(server)
            .get(`/api/v2/subcontrollers/${id}/hotspot-password`)
            .expect(200);
          assert.deepEqual(password.body["content"].data, { hotspotPassword: null });
          await request(server)
            .post(`/api/v2/subcontrollers/${id}/esp32/provisioned`)
            .send({ apPassword: "new-pass" })
            .expect(409);

          const readopted = await request(server)
            .post("/api/v2/subcontrollers/esp32/adopt")
            .send(setup)
            .expect(200);
          const { id: readoptedId, key, apPassword } = readopted.body["content"].data;
          assert.equal(readoptedId, id);
          await request(server)
            .post(`/api/v2/subcontrollers/${id}/esp32/provisioned`)
            .send({ apPassword })
            .expect(200);

          const subcontrollers = app.get("sprootDB").subcontrollers;
          assert.equal(await subcontrollers.promotePendingDeviceKeyAsync(id, key), 1);
          const row = (await subcontrollers.getAllAsync()).find(
            (device: { id: number }) => device.id === id,
          );
          assert.deepInclude(row, {
            deviceKey: key,
            pendingDeviceKey: null,
            hotspotPassword: apPassword,
            pendingHotspotPassword: null,
          });
        } finally {
          await request(server).delete(`/api/v2/subcontrollers/${id}`).expect(200);
        }
      });
    });

    describe("POST esp32/provisioned", async () => {
      async function adoptAsync(hostName: string): Promise<{ id: number; apPassword: string }> {
        const adopted = await request(server)
          .post("/api/v2/subcontrollers/esp32/adopt")
          .send({ hostName, version: "1.0.0", protocol: 1 })
          .expect((response) => assert.oneOf(response.status, [200, 201]));
        return adopted.body["content"].data;
      }

      async function hotspotPasswordsAsync(id: number) {
        const device = (await app.get("sprootDB").subcontrollers.getAllAsync()).find(
          (device: { id: number }) => device.id === id,
        );
        return {
          hotspotPassword: device.hotspotPassword,
          pendingHotspotPassword: device.pendingHotspotPassword,
        };
      }

      it("should return 200 and confirm the pending hotspot password, then again without a change", async () => {
        const { id, apPassword } = await adoptAsync("sproot-provisioned-1");
        try {
          const response = await request(server)
            .post(`/api/v2/subcontrollers/${id}/esp32/provisioned`)
            .send({ apPassword })
            .expect(200);
          validateMiddlewareValues(response);
          assert.deepEqual(response.body["content"].data, { confirmed: true });
          assert.deepEqual(await hotspotPasswordsAsync(id), {
            hotspotPassword: apPassword,
            pendingHotspotPassword: null,
          });

          await request(server)
            .post(`/api/v2/subcontrollers/${id}/esp32/provisioned`)
            .send({ apPassword })
            .expect(200);
        } finally {
          await request(server).delete(`/api/v2/subcontrollers/${id}`).expect(200);
        }
      });

      it("should keep the old hotspot password when a setup is never confirmed", async () => {
        const first = await adoptAsync("sproot-provisioned-2");
        try {
          await request(server)
            .post(`/api/v2/subcontrollers/${first.id}/esp32/provisioned`)
            .send({ apPassword: first.apPassword })
            .expect(200);
          const second = await adoptAsync("sproot-provisioned-2");

          const response = await request(server)
            .get(`/api/v2/subcontrollers/${first.id}/hotspot-password`)
            .expect(200);
          assert.deepEqual(response.body["content"].data, { hotspotPassword: first.apPassword });
          assert.deepEqual(await hotspotPasswordsAsync(first.id), {
            hotspotPassword: first.apPassword,
            pendingHotspotPassword: second.apPassword,
          });
        } finally {
          await request(server).delete(`/api/v2/subcontrollers/${first.id}`).expect(200);
        }
      });

      it("should return 409 for a hotspot password a newer setup replaced", async () => {
        const first = await adoptAsync("sproot-provisioned-3");
        try {
          const second = await adoptAsync("sproot-provisioned-3");
          const response = await request(server)
            .post(`/api/v2/subcontrollers/${first.id}/esp32/provisioned`)
            .send({ apPassword: first.apPassword })
            .expect(409);
          validateMiddlewareValues(response);
          assert.deepEqual(await hotspotPasswordsAsync(first.id), {
            hotspotPassword: null,
            pendingHotspotPassword: second.apPassword,
          });
        } finally {
          await request(server).delete(`/api/v2/subcontrollers/${first.id}`).expect(200);
        }
      });

      it("should return 404 for a subcontroller that does not exist", async () => {
        const response = await request(server)
          .post("/api/v2/subcontrollers/999999/esp32/provisioned")
          .send({ apPassword: "whatever-pass" })
          .expect(404);
        validateMiddlewareValues(response);
      });

      it("should return 400 for an invalid id or a missing password", async () => {
        for (const [path, body] of [
          ["/api/v2/subcontrollers/abc/esp32/provisioned", { apPassword: "whatever-pass" }],
          [`/api/v2/subcontrollers/${createdSubcontrollerId}/esp32/provisioned`, {}],
        ] as const) {
          const response = await request(server).post(path).send(body).expect(400);
          validateMiddlewareValues(response);
        }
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
      it("should return 200 and the hotspot password once the device accepts it", async () => {
        const adopted = await request(server)
          .post("/api/v2/subcontrollers/esp32/adopt")
          .send({ hostName: "sproot-hotspot-1", version: "1.0.0", protocol: 1 })
          .expect(201);
        const { id, apPassword } = adopted.body["content"].data;

        try {
          const before = await request(server)
            .get(`/api/v2/subcontrollers/${id}/hotspot-password`)
            .expect(200);
          validateMiddlewareValues(before);
          assert.deepEqual(before.body["content"].data, { hotspotPassword: null });

          await request(server)
            .post(`/api/v2/subcontrollers/${id}/esp32/provisioned`)
            .send({ apPassword })
            .expect(200);
          const response = await request(server)
            .get(`/api/v2/subcontrollers/${id}/hotspot-password`)
            .expect(200);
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
        const connections = app.get(DI_KEYS.ESP32Connections) as ESP32ConnectionRegistry;
        const connection = connections.get(createdSubcontrollerId);
        assert.isDefined(connection);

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
        assert.strictEqual(
          connections.get(createdSubcontrollerId),
          connection,
          "a rename keeps the connection, and any update running over it",
        );
      });

      it("should return 404 for a subcontroller that does not exist", async () => {
        await request(server)
          .patch("/api/v2/subcontrollers/999999")
          .send({ name: "Missing" })
          .expect(404);
      });
    });

    describe("Database failures", async () => {
      it("should return 503 and say what failed", async () => {
        const { subcontrollers } = app.get(DI_KEYS.SprootDB) as ISprootDB;
        const sandbox = sinon.createSandbox();
        for (const method of ["getAllAsync", "addAsync", "deleteAsync"] as const) {
          sandbox.stub(subcontrollers, method).rejects(new Error("down"));
        }
        const path = "/api/v2/subcontrollers";
        const agent = request(server);
        try {
          for (const [pending, message] of [
            [agent.get(path), "Failed to retrieve subcontrollers"],
            [
              agent.post(path).send({ name: "Down", hostName: "sproot-down.local" }),
              "Failed to add subcontroller",
            ],
            [agent.patch(`${path}/1`).send({ name: "Down" }), "Failed to update subcontroller"],
            [agent.delete(`${path}/1`), "Failed to delete subcontroller"],
            [
              agent
                .post(`${path}/esp32/adopt`)
                .send({ hostName: "sproot-down", version: "1.0.0", protocol: 1 }),
              "Failed to adopt subcontroller",
            ],
            [
              agent.post(`${path}/1/esp32/provisioned`).send({ apPassword: "whatever-pass" }),
              "Failed to confirm the hotspot password",
            ],
          ] as const) {
            const response = await pending.expect(503);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body.error.details, [`${message}: down`]);
          }
        } finally {
          sandbox.restore();
        }
      });
    });

    describe("Ids in another notation", async () => {
      it("should not rename or delete the subcontroller that the id starts with", async () => {
        const created = await request(server)
          .post("/api/v2/subcontrollers")
          .send({ name: "Kept", hostName: "sproot-kept.local" })
          .expect(201);
        const { id } = created.body["content"].data;
        try {
          const path = `/api/v2/subcontrollers/${id}e6`;
          await request(server).patch(path).send({ name: "x" }).expect(404);
          await request(server).delete(path).expect(404);

          const listed = await request(server).get("/api/v2/subcontrollers").expect(200);
          assert.deepInclude(listed.body["content"].data.recognized, created.body["content"].data);
        } finally {
          await request(server).delete(`/api/v2/subcontrollers/${id}`).expect(200);
        }
      });
    });

    describe("Names", async () => {
      it("should refuse an empty or blank name, and keep the saved one", async () => {
        const created = await request(server)
          .post("/api/v2/subcontrollers")
          .send({ name: "Named", hostName: "sproot-named.local" })
          .expect(201);
        const path = `/api/v2/subcontrollers/${created.body["content"].data.id}`;
        try {
          for (const name of ["", "  "]) {
            const response = await request(server).patch(path).send({ name }).expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body.error.details, ["name must not be empty"]);
          }
          const listed = await request(server).get("/api/v2/subcontrollers").expect(200);
          assert.deepInclude(listed.body["content"].data.recognized, created.body["content"].data);
        } finally {
          await request(server).delete(path).expect(200);
        }
      });

      it("should load a subcontroller saved without a name, and allow naming it", async () => {
        const knex = app.get(DI_KEYS.KnexConnection) as Knex;
        const [{ id }] = await knex("subcontrollers")
          .insert({ name: "", hostName: "sproot-unnamed.local", type: "ESP32" })
          .returning("id");
        const path = `/api/v2/subcontrollers/${id}`;
        try {
          const listed = await request(server).get("/api/v2/subcontrollers").expect(200);
          const saved = { id, name: "", hostName: "sproot-unnamed.local", type: "ESP32" };
          assert.deepInclude(listed.body["content"].data.recognized, saved);

          const unchanged = await request(server).patch(path).send({}).expect(200);
          assert.deepEqual(unchanged.body["content"].data, saved);
          const named = await request(server).patch(path).send({ name: "Named" }).expect(200);
          assert.equal(named.body["content"].data.name, "Named");
        } finally {
          await request(server).delete(path).expect(200);
        }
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

      it("should close the connection when the devices cannot be refreshed", async () => {
        const created = await request(server)
          .post("/api/v2/subcontrollers")
          .send({ name: "Removed", hostName: "sproot-removed.local" })
          .expect(201);
        const { id } = created.body["content"].data;
        const connections = app.get(DI_KEYS.ESP32Connections) as ESP32ConnectionRegistry;
        assert.isDefined(connections.get(id));
        const sandbox = sinon.createSandbox();
        const refreshes = [
          sandbox.stub(app.get(DI_KEYS.SensorList) as SensorList, "regenerateAsync"),
          sandbox.stub(app.get(DI_KEYS.OutputList) as OutputList, "regenerateAsync"),
        ];
        refreshes.forEach((refresh) => refresh.rejects(new Error("database down")));
        // Outside mocha, an unhandled rejection ends the server.
        const unhandledRejection = sinon.stub();
        process.on("unhandledRejection", unhandledRejection);

        try {
          await request(server).delete(`/api/v2/subcontrollers/${id}`).expect(200);

          assert.isUndefined(connections.get(id));
          refreshes.forEach((refresh) => assert.isTrue(refresh.calledOnce));
          assert.isTrue(unhandledRejection.notCalled);
        } finally {
          process.off("unhandledRejection", unhandledRejection);
          sandbox.restore();
        }
      });

      it("should keep a connected device's connection open until its outputs are off", async () => {
        const created = await request(server)
          .post("/api/v2/subcontrollers")
          .send({ name: "Connected", hostName: "sproot-connected.local" })
          .expect(201);
        const { id } = created.body["content"].data;
        const connections = app.get(DI_KEYS.ESP32Connections) as ESP32ConnectionRegistry;
        const sandbox = sinon.createSandbox();
        try {
          sandbox
            .stub(connections, "statusOf")
            .returns({ state: "connected", since: new Date().toISOString() });
          sandbox
            .stub(app.get(DI_KEYS.OutputList) as OutputList, "regenerateAsync")
            .callThrough()
            .onFirstCall()
            .rejects(new Error("database down"));

          await request(server).delete(`/api/v2/subcontrollers/${id}`).expect(200);
          assert.isDefined(connections.get(id));

          for (let attempt = 0; attempt < 60 && connections.get(id); attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
          assert.isUndefined(connections.get(id));
        } finally {
          sandbox.restore();
        }
      });
    });

    describe("firmware/esp32/ota-update", async () => {
      const OTHER_KEY = "5a".repeat(32);
      let sandbox: sinon.SinonSandbox;
      let device: FakeDevice | null = null;
      let deviceId: number | null = null;

      beforeEach(() => {
        sandbox = sinon.createSandbox();
      });

      afterEach(async () => {
        sandbox.restore();
        if (deviceId != null) {
          await request(server).delete(`/api/v2/subcontrollers/${deviceId}`).expect(200);
          deviceId = null;
        }
        await device?.closeAsync();
        device = null;
      });

      /** Adopts an ESP32, points its host name at a fake device holding its key, and waits for the connection. */
      async function connectFakeDeviceAsync(
        hostName: string,
        version: string,
      ): Promise<FakeDevice> {
        const adopted = await request(server)
          .post("/api/v2/subcontrollers/esp32/adopt")
          .send({ hostName, version, protocol: 1 })
          .expect(201);
        const { id, key } = adopted.body["content"].data;
        deviceId = id;
        device = await FakeDevice.startAsync(key);
        device.version = version;
        const address = device.address;
        const mdnsService = app.get(DI_KEYS.MdnsService) as MdnsService;
        sandbox
          .stub(mdnsService, "getIPAddressByHostName")
          .callsFake((name) => (name === `${hostName}.local` ? address : null));
        await (app.get(DI_KEYS.ESP32Connections) as ESP32ConnectionRegistry).rebuildAsync(id);
        await waitForStateAsync(id, "connected");
        return device;
      }

      async function waitForStateAsync(id: number, state: string): Promise<void> {
        for (let attempt = 0; attempt < 100; attempt++) {
          const response = await request(server)
            .get(`/api/v2/subcontrollers/${id}/connection-status`)
            .expect(200);
          if (response.body["content"].data.status?.state === state) {
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        throw new Error(`subcontroller ${id} did not reach ${state}`);
      }

      async function updateStatusAsync(id: number) {
        const response = await request(server)
          .get(`/api/v2/subcontrollers/firmware/esp32/ota-update/${id}`)
          .expect(200);
        validateMiddlewareValues(response);
        return response.body["content"].data;
      }

      async function waitForUpdateAsync(
        id: number,
        check: (status: { state: string; received?: number }) => boolean,
        timeoutMs = 2000,
      ) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
          if (check(await updateStatusAsync(id))) {
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error("the update status did not change in time");
      }

      it("should return 202, then send the published firmware over the connection until the device installs it", async function () {
        this.timeout(30000);
        const fake = await connectFakeDeviceAsync("sproot-ota-1", "v0.0.1");
        const id = deviceId!;
        assert.equal((await updateStatusAsync(id)).state, "idle");

        const response = await request(server)
          .post(`/api/v2/subcontrollers/firmware/esp32/ota-update/${id}`)
          .expect(202);
        validateMiddlewareValues(response);
        const manifest = (
          await request(server).get("/api/v2/subcontrollers/firmware/esp32/manifest").expect(200)
        ).body["content"].data;
        assert.equal(response.body["content"].data.update.state, "updating");
        assert.equal(response.body["content"].data.update.version, manifest.version);

        const begin = fake.requests.find((message) => message.op === "updateBegin")!;
        assert.equal(begin["size"], manifest.size);
        assert.equal(begin["sha256"], manifest.sha256);

        await waitForUpdateAsync(id, (status) => status.state !== "updating", 25000);
        const status = await updateStatusAsync(id);
        assert.deepInclude(status, {
          state: "succeeded",
          version: manifest.version,
          received: manifest.size,
          size: manifest.size,
          message: "Update complete, restarting",
        });
        const binary = await request(server)
          .get("/api/v2/subcontrollers/firmware/esp32/binary")
          .buffer(true)
          .parse((res, callback) => {
            const chunks: Buffer[] = [];
            res.on("data", (chunk: Buffer) => chunks.push(chunk));
            res.on("end", () => callback(null, Buffer.concat(chunks)));
          })
          .expect(200);
        assert.isTrue(fake.installed!.equals(binary.body), "the device got the binary served");
        assert.equal(createHash("sha256").update(fake.installed!).digest("hex"), manifest.sha256);
      });

      it("should report the device refusing the image partway through", async function () {
        this.timeout(15000);
        const fake = await connectFakeDeviceAsync("sproot-ota-7", "v0.0.1");
        fake.handle = (message) =>
          message.op === "updateChunk" && message["offset"] === 4096
            ? {
                reply: JSON.stringify({
                  id: message.id,
                  error: { code: "device_error", message: "Writing the update failed" },
                }),
              }
            : fake.defaultReply(message);

        await request(server)
          .post(`/api/v2/subcontrollers/firmware/esp32/ota-update/${deviceId}`)
          .expect(202);
        await waitForUpdateAsync(deviceId!, (status) => status.state === "failed");
        assert.deepInclude(await updateStatusAsync(deviceId!), {
          received: 4096,
          message: "Writing the update failed",
        });
        assert.isNull(fake.installed);
      });

      it("should return 500 and send nothing when the firmware does not match its manifest", async function () {
        this.timeout(15000);
        const fake = await connectFakeDeviceAsync("sproot-ota-8", "v0.0.1");
        const manifest = (await FirmwareManager.ESP32.getESP32ManifestAsync()) as object;
        sandbox
          .stub(FirmwareManager.ESP32, "getESP32ManifestAsync")
          .resolves({ ...manifest, sha256: "0".repeat(64) });

        const response = await request(server)
          .post(`/api/v2/subcontrollers/firmware/esp32/ota-update/${deviceId}`)
          .expect(500);
        validateMiddlewareValues(response);
        assert.equal(
          response.body["error"].details[0],
          "The firmware does not match the size and SHA-256 in its manifest.",
        );
        assert.isFalse(fake.requests.some((message) => message.op.startsWith("update")));
      });

      it("should return 409 when the device is already updating", async function () {
        this.timeout(15000);
        const fake = await connectFakeDeviceAsync("sproot-ota-2", "v0.0.1");
        fake.update = { size: 1, sha256: "ab".repeat(32), chunks: [], received: 0 };

        const response = await request(server)
          .post(`/api/v2/subcontrollers/firmware/esp32/ota-update/${deviceId}`)
          .expect(409);
        validateMiddlewareValues(response);
        assert.deepEqual(response.body["error"].details, ["An update is already in progress"]);
      });

      it("should return 502 when the device answers with an error", async function () {
        this.timeout(15000);
        const fake = await connectFakeDeviceAsync("sproot-ota-3", "v0.0.1");
        fake.handle = (message) =>
          message.op === "updateBegin"
            ? {
                reply: JSON.stringify({
                  id: message.id,
                  error: { code: "unknown_op", message: "unknown op updateBegin" },
                }),
              }
            : fake.defaultReply(message);

        const response = await request(server)
          .post(`/api/v2/subcontrollers/firmware/esp32/ota-update/${deviceId}`)
          .expect(502);
        validateMiddlewareValues(response);
        assert.match(response.body["error"].details[0], /refused the update: unknown_op/);
      });

      it("should return 409 when the device already runs the published firmware", async function () {
        this.timeout(15000);
        const manifest = (
          await request(server).get("/api/v2/subcontrollers/firmware/esp32/manifest").expect(200)
        ).body["content"].data;
        const fake = await connectFakeDeviceAsync("sproot-ota-4", manifest.version);

        const response = await request(server)
          .post(`/api/v2/subcontrollers/firmware/esp32/ota-update/${deviceId}`)
          .expect(409);
        validateMiddlewareValues(response);
        assert.isUndefined(fake.requests.find((message) => message.op === "updateBegin"));
      });

      it("should return 502 when the device refuses Sproot's key", async function () {
        this.timeout(15000);
        const fake = await connectFakeDeviceAsync("sproot-ota-5", "v0.0.1");
        fake.key = Buffer.from(OTHER_KEY, "hex");
        fake.drop();
        await waitForStateAsync(deviceId!, "handshakeFailed");

        const response = await request(server)
          .post(`/api/v2/subcontrollers/firmware/esp32/ota-update/${deviceId}`)
          .expect(502);
        validateMiddlewareValues(response);
        assert.equal(response.body["error"].name, "Handshake Failed");
      });

      it("should return 500 when the firmware manifest is malformed", async function () {
        this.timeout(15000);
        const fake = await connectFakeDeviceAsync("sproot-ota-6", "v0.0.1");
        sandbox
          .stub(FirmwareManager.ESP32, "getESP32ManifestAsync")
          .resolves({ version: "v9.0.0", path: "/firmware.bin", size: 10 });

        const response = await request(server)
          .post(`/api/v2/subcontrollers/firmware/esp32/ota-update/${deviceId}`)
          .expect(500);
        validateMiddlewareValues(response);
        assert.equal(
          response.body["error"].details[0],
          "The firmware manifest is malformed: sha256 must be 64 hex characters.",
        );
        assert.isUndefined(fake.requests.find((message) => message.op === "updateBegin"));
      });

      it("should turn off a deleted ESP32's outputs and clear its failsafe values before disconnecting", async function () {
        this.timeout(10000);
        const fake = await connectFakeDeviceAsync("sproot-delete-1", "v0.0.1");
        fake.handle = (message) => {
          if (message.op === "pca9685FailsafeClear") {
            return { reply: JSON.stringify({ id: message.id, result: {} }) };
          }
          if (message.op === "pca9685Write" || message.op === "pca9685Failsafe") {
            const { address, pin, value } = message;
            return { reply: JSON.stringify({ id: message.id, result: { address, pin, value } }) };
          }
          return fake.defaultReply(message);
        };
        await request(server)
          .post("/api/v2/outputs")
          .send({
            model: "ESP32_PCA9685",
            subcontrollerId: deviceId,
            address: "0x40",
            name: "ESP32 Delete Output",
            pin: "3",
            isPwm: true,
            isInvertedPwm: false,
            color: "#82c91e",
            automationTimeout: 1,
            failsafeValue: 25,
          })
          .expect(201);
        const synced = () =>
          fake.requests.some(
            (message) => message.op === "pca9685Failsafe" && message["value"] === 25,
          ) && fake.requests.some((message) => message.op === "pca9685Write");
        for (let attempt = 0; attempt < 100 && !synced(); attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.isTrue(synced());
        const before = fake.requests.length;

        await request(server).delete(`/api/v2/subcontrollers/${deviceId}`).expect(200);
        deviceId = null;

        const sent = fake.requests.slice(before).map((message) => ({
          op: message.op,
          pin: message["pin"],
          value: message["value"],
        }));
        assert.deepEqual(
          sent.filter((message) => message.op !== "ping"),
          [
            { op: "pca9685Write", pin: 3, value: 0 },
            { op: "pca9685Failsafe", pin: 3, value: null },
            { op: "pca9685FailsafeClear", pin: undefined, value: undefined },
          ],
        );
        assert.isEmpty(
          Object.values(app.get("outputList").outputs).filter(
            (output) => (output as { name: string }).name === "ESP32 Delete Output",
          ),
        );
      });

      it("should return 409 for an ESP32 that has not been set up", async () => {
        const created = await request(server)
          .post("/api/v2/subcontrollers")
          .send({ name: "OTA Device", hostName: "sproot-ota.local" })
          .expect(201);
        deviceId = created.body["content"].data.id;
        const response = await request(server)
          .post(`/api/v2/subcontrollers/firmware/esp32/ota-update/${deviceId}`)
          .expect(409);
        validateMiddlewareValues(response);
        assert.match(response.body["error"].details[0], /has not been set up/);
        assert.equal((await updateStatusAsync(deviceId!)).state, "idle");
      });

      it("should return 404 for a subcontroller that does not exist", async () => {
        await request(server)
          .post("/api/v2/subcontrollers/firmware/esp32/ota-update/999999")
          .expect(404);
        await request(server)
          .get("/api/v2/subcontrollers/firmware/esp32/ota-update/999999")
          .expect(404);
      });

      it("should return 400 for an invalid id", async () => {
        await request(server)
          .post("/api/v2/subcontrollers/firmware/esp32/ota-update/abc")
          .expect(400);
        await request(server)
          .get("/api/v2/subcontrollers/firmware/esp32/ota-update/abc")
          .expect(400);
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

              assert.containsAllKeys(data, ["version", "path", "size", "sha256"]);
            });
          });
        });
        describe("Bootloader", async () => {
          describe("GET", async () => {
            it("should return 200 and esp32 bootloader binary", async () => {
              const response = await request(server)
                .get("/api/v2/subcontrollers/firmware/esp32/bootloader")
                .expect(200);
              validateRequestIdHeader(response);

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
              validateRequestIdHeader(response);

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
              validateRequestIdHeader(response);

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
              validateRequestIdHeader(response);

              assert.equal(response.headers["content-type"], "application/octet-stream");
              assert.isNotNull(response.body);
            });
          });
        });
      });
    });
  });
});
