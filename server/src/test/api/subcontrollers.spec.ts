import { assert } from "chai";
import request from "supertest";
import { validateMiddlewareValues, validateRequestIdHeader } from "../utils";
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
        assert.isString(subcontrollers[0].secureToken);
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
      });
    });

    describe("PATCH", async () => {
      it("should return a 200 and update a subcontroller in the database", async () => {
        let subcontrollers = await app.get("sprootDB").subcontrollers.getAllAsync();
        const secureToken = subcontrollers[0].secureToken;
        assert.lengthOf(subcontrollers, 1);
        assert.equal(subcontrollers[0].name, "Test Device");

        await request(server)
          .patch(`/api/v2/subcontrollers/${createdSubcontrollerId}`)
          .send({
            name: "Updated Test Device",
          })
          .expect(200);

        subcontrollers = await app.get("sprootDB").subcontrollers.getAllAsync();
        assert.lengthOf(subcontrollers, 1);
        assert.equal(subcontrollers[0].name, "Updated Test Device");
        assert.equal(subcontrollers[0].hostName, "sproot-device-8af4.local");
        assert.equal(subcontrollers[0].type, "ESP32");
        assert.equal(subcontrollers[0].secureToken, secureToken);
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
