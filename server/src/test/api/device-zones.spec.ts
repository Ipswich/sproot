import { assert } from "chai";
import request from "supertest";
import { validateMiddlewareValues } from "../utils";
import { app, server } from "../setup";

describe("API Tests", function () {
  this.timeout(5000);

  describe("Device Zone Routes", async () => {
    describe("GET", async () => {
      it("should return 200 and all device zones", async () => {
        const response = await request(server).get("/api/v2/device-zones").expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.lengthOf(content.data, 2);
        assert.containsAllKeys(content.data[0], ["id", "name"]);
        assert.containsAllKeys(content.data[1], ["id", "name"]);
      });
    });

    describe("Ids in another notation", async () => {
      it("should not rename or delete the device zone that the id starts with", async () => {
        const before = await app.get("sprootDB").deviceZones.getAllAsync();

        await request(server).patch("/api/v2/device-zones/1e6").send({ name: "x" }).expect(404);
        await request(server).delete("/api/v2/device-zones/1e6").expect(404);

        assert.deepEqual(await app.get("sprootDB").deviceZones.getAllAsync(), before);
      });
    });

    describe("Create, Update, Delete", async () => {
      describe("POST", async () => {
        it("should return 201", async () => {
          assert.lengthOf(await app.get("sprootDB").deviceZones.getAllAsync(), 2);
          const response = await request(server)
            .post("/api/v2/device-zones")
            .send({
              name: "Test Device Group",
            })
            .expect(201);

          validateMiddlewareValues(response);
          const content = response.body["content"];

          assert.equal(content.data.name, "Test Device Group");
          assert.equal(content.data.id, 3);
        });

        describe("PATCH", async () => {
          it("should return 200", async () => {
            assert.equal(
              (await app.get("sprootDB").deviceZones.getAllAsync())[2].name,
              "Test Device Group",
            );
            const response = await request(server)
              .patch("/api/v2/device-zones/3")
              .send({
                name: "Test1 Device Group",
              })
              .expect(200);

            validateMiddlewareValues(response);
            const content = response.body["content"];

            assert.equal(
              (await app.get("sprootDB").deviceZones.getAllAsync())[2].name,
              "Test1 Device Group",
            );
            assert.containsAllKeys(content.data, ["id", "name"]);
          });
        });

        describe("DELETE", async () => {
          it("should return 200", async () => {
            assert.lengthOf(await app.get("sprootDB").deviceZones.getAllAsync(), 3);
            const response = await request(server).delete("/api/v2/device-zones/3").expect(200);
            validateMiddlewareValues(response);
            assert.lengthOf(await app.get("sprootDB").deviceZones.getAllAsync(), 2);
          });
        });
      });
    });

    describe("Deleting a zone with devices", async () => {
      it("should remove the zone from its sensors and outputs", async () => {
        const created = await request(server)
          .post("/api/v2/device-zones")
          .send({ name: "Temporary" })
          .expect(201);
        const deviceZoneId = created.body["content"].data.id;
        const devices = ["/api/v2/sensors/1", "/api/v2/outputs/1"];
        const before = [];
        for (const device of devices) {
          before.push((await request(server).get(device).expect(200)).body["content"].data[0]);
          await request(server).patch(device).send({ deviceZoneId }).expect(200);
        }

        await request(server).delete(`/api/v2/device-zones/${deviceZoneId}`).expect(200);

        for (const [index, device] of devices.entries()) {
          const response = await request(server).get(device).expect(200);
          assert.isNull(response.body["content"].data[0].deviceZoneId);
          const { name, deviceZoneId: savedZoneId } = before[index];
          await request(server).patch(device).send({ name }).expect(200);
          await request(server).patch(device).send({ deviceZoneId: savedZoneId }).expect(200);
        }
      });
    });
  });
});
