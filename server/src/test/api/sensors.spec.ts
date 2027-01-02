import { assert } from "chai";
import request from "supertest";
import sinon from "sinon";
import { validateMiddlewareValues } from "../utils";
import { app, server } from "../setup";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";
import { ISprootDB } from "../../database/ISprootDB";
import { DS18B20 } from "../../sensors/DS18B20";

describe("API Tests", function () {
  this.timeout(5000);

  describe("Sensor Routes", async () => {
    describe("Sensors", async () => {
      const sensorKeys = [
        "id",
        "name",
        "model",
        "subcontrollerId",
        "address",
        "color",
        "lastReading",
        "lastReadingTime",
        "units",
        "pin",
        "deviceZoneId",
        "lowCalibrationPoint",
        "highCalibrationPoint",
      ];
      describe("GET", async () => {
        it("should return 200 and all sensors", async () => {
          const response = await request(server).get("/api/v2/sensors").expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.lengthOf(content.data, 4);
          assert.lengthOf(Object.keys(content.data[0]), sensorKeys.length);
          assert.containsAllKeys(content.data[0], sensorKeys);
          assert.containsAllKeys(content.data[1], sensorKeys);
          assert.containsAllKeys(content.data[0].units, ["humidity", "pressure", "temperature"]);
          assert.containsAllKeys(content.data[1].units, ["temperature"]);
        });

        it("should return 200 and a single sensor", async () => {
          const response = await request(server).get("/api/v2/sensors/1").expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.lengthOf(content.data, 1);
          assert.containsAllKeys(content.data[0], sensorKeys);
          assert.containsAllKeys(content.data[0].units, ["humidity", "pressure", "temperature"]);
        });
      });

      describe("GET data with a custom downsample", async () => {
        const getDataAsync = (downsample: string) =>
          request(server)
            .get("/api/v2/sensors/1/data")
            .query({
              "timeRange.start": new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
              "timeRange.end": new Date().toISOString(),
              readingTypes: ["temperature"],
              downsample,
            });

        it("should return 200 for a time range that is not URL encoded", async () => {
          const start = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
          const end = new Date().toISOString();
          const response = await request(server)
            .get(
              `/api/v2/sensors/1/data?timeRange.start=${start}&timeRange.end=${end}&readingTypes=temperature`,
            )
            .expect(200);
          assert.isAbove(response.body["content"].xAxis.values.length, 0);
        });

        for (const downsample of ["1m", "15 minutes", "4 hours", "1 month"]) {
          it(`should return 200 for "${downsample}"`, async () => {
            const response = await getDataAsync(downsample).expect(200);
            validateMiddlewareValues(response);
            assert.isAbove(response.body["content"].xAxis.values.length, 0);
          });
        }

        for (const downsample of [
          `1m', "logTime") AS bucket, (SELECT 1) --`,
          "nope",
          "   ",
          "0 minutes",
          "-5 minutes",
          "1 month 1 day",
          "constructor",
        ]) {
          it(`should return 400 for "${downsample}"`, async () => {
            const response = await getDataAsync(downsample).expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"].details, [
              "downsample must be a valid, positive interval",
            ]);
          });
        }
      });

      describe("Create, Update, Delete", async () => {
        let createdSensorId: number;

        describe("POST", async () => {
          it("should return 201", async () => {
            assert.lengthOf(Object.keys(app.get("sensorList").sensors), 4);
            const response = await request(server)
              .post("/api/v2/sensors")
              .send({
                name: "Test Sensor",
                model: "BME280",
                address: "0x76",
                color: "#82c91e",
                deviceZoneId: "1",
              })
              .expect(201);
            const content = response.body["content"];
            validateMiddlewareValues(response);
            createdSensorId = content.data.id;
            assert.lengthOf(Object.keys(app.get("sensorList").sensors), 5);
            assert.strictEqual(app.get("sensorList").sensors[createdSensorId].deviceZoneId, 1);
            assert.isNumber(content.data.id);
            assert.containsAllKeys(content.data, ["name", "model", "address", "color"]);
          });

          it("should return 400 for an empty or blank name", async () => {
            const sensorCount = Object.keys(app.get("sensorList").sensors).length;
            for (const name of ["", "  "]) {
              const response = await request(server)
                .post("/api/v2/sensors")
                .send({ name, model: "BME280", address: "0x77", color: "#82c91e" })
                .expect(400);
              validateMiddlewareValues(response);
              assert.deepEqual(response.body["error"]["details"], ["name must not be empty"]);
            }
            assert.lengthOf(Object.keys(app.get("sensorList").sensors), sensorCount);
          });

          it("should return 400 for a zone id that is too large, sent as text", async () => {
            const sensorCount = Object.keys(app.get("sensorList").sensors).length;
            const response = await request(server)
              .post("/api/v2/sensors")
              .send({
                name: "Oversized Zone Sensor",
                model: "BME280",
                address: "0x77",
                color: "#82c91e",
                deviceZoneId: "2147483648",
              })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "deviceZoneId must be a whole number",
              "deviceZoneId is not in the expected format",
            ]);
            assert.lengthOf(Object.keys(app.get("sensorList").sensors), sensorCount);
          });

          it("should return 400 for a zone that does not exist", async () => {
            const sensorCount = Object.keys(app.get("sensorList").sensors).length;
            const response = await request(server)
              .post("/api/v2/sensors")
              .send({
                name: "Missing Zone Sensor",
                model: "BME280",
                address: "0x77",
                color: "#82c91e",
                deviceZoneId: 999999,
              })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "Device zone with ID 999999 not found.",
            ]);
            assert.lengthOf(Object.keys(app.get("sensorList").sensors), sensorCount);
          });

          it("should return 400 for a subcontroller that does not exist", async () => {
            const sensorCount = Object.keys(app.get("sensorList").sensors).length;
            const response = await request(server)
              .post("/api/v2/sensors")
              .send({
                name: "Missing Subcontroller Sensor",
                model: "ESP32_BME280",
                subcontrollerId: 999999,
                address: "0x77",
                color: "#82c91e",
              })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "Subcontroller with ID 999999 not found.",
            ]);
            assert.lengthOf(Object.keys(app.get("sensorList").sensors), sensorCount);
          });
        });

        describe("PATCH", async () => {
          it("should return 200", async () => {
            assert.equal(app.get("sensorList").sensors[createdSensorId].name, "Test Sensor");
            const response = await request(server)
              .patch(`/api/v2/sensors/${createdSensorId}`)
              .send({
                name: "Test1 Sensor",
                model: "BME280",
                address: "0x76",
                color: "#82c91e",
              })
              .expect(200);
            const content = response.body["content"];
            validateMiddlewareValues(response);
            assert.equal(app.get("sensorList").sensors[createdSensorId].name, "Test1 Sensor");
            assert.containsAllKeys(content.data, ["name", "model", "address", "color"]);
          });

          it("should return 400 for an empty or blank name, and keep the saved one", async () => {
            const sensor = app.get("sensorList").sensors[createdSensorId];
            const savedName = sensor.name;
            for (const name of ["", "  "]) {
              const response = await request(server)
                .patch(`/api/v2/sensors/${createdSensorId}`)
                .send({ name })
                .expect(400);
              validateMiddlewareValues(response);
              assert.deepEqual(response.body["error"]["details"], ["name must not be empty"]);
            }
            assert.equal(sensor.name, savedName);
          });

          it("should change and clear the zone", async () => {
            const changeResponse = await request(server)
              .patch(`/api/v2/sensors/${createdSensorId}`)
              .send({ deviceZoneId: "2" })
              .expect(200);
            validateMiddlewareValues(changeResponse);
            assert.strictEqual(app.get("sensorList").sensors[createdSensorId].deviceZoneId, 2);

            const clearResponse = await request(server)
              .patch(`/api/v2/sensors/${createdSensorId}`)
              .send({ deviceZoneId: null })
              .expect(200);
            validateMiddlewareValues(clearResponse);
            assert.isNull(app.get("sensorList").sensors[createdSensorId].deviceZoneId);
          });

          it("should return 400 for a zone id that is too large, sent as text", async () => {
            const { deviceZoneId } = app.get("sensorList").sensors[createdSensorId];
            const response = await request(server)
              .patch(`/api/v2/sensors/${createdSensorId}`)
              .send({ deviceZoneId: "2147483648" })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "deviceZoneId must be a whole number",
              "deviceZoneId is not in the expected format",
            ]);
            assert.strictEqual(
              app.get("sensorList").sensors[createdSensorId].deviceZoneId,
              deviceZoneId,
            );
          });

          it("should return 400 for a zone that does not exist, and change nothing", async () => {
            const sensorPath = `/api/v2/sensors/${createdSensorId}`;
            const before = await request(server).get(sensorPath).expect(200);
            const response = await request(server)
              .patch(sensorPath)
              .send({ name: "Refused", deviceZoneId: 999999 })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "Device zone with ID 999999 not found.",
            ]);
            const after = await request(server).get(sensorPath).expect(200);
            for (const key of ["name", "deviceZoneId"]) {
              assert.deepEqual(
                after.body["content"].data[0][key],
                before.body["content"].data[0][key],
              );
            }
            const [saved] = await app.get(DI_KEYS.SprootDB).sensors.getByIdAsync(createdSensorId);
            assert.equal(saved.name, before.body["content"].data[0].name);
          });

          it("should return 400 for a subcontroller that does not exist, and change nothing", async () => {
            const sensorPath = `/api/v2/sensors/${createdSensorId}`;
            const before = await request(server).get(sensorPath).expect(200);
            const response = await request(server)
              .patch(sensorPath)
              .send({ name: "Refused", model: "ESP32_BME280", subcontrollerId: 999999 })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "Subcontroller with ID 999999 not found.",
            ]);
            const after = await request(server).get(sensorPath).expect(200);
            for (const key of ["name", "model", "subcontrollerId"]) {
              assert.deepEqual(
                after.body["content"].data[0][key],
                before.body["content"].data[0][key],
              );
            }
            const [saved] = await app.get(DI_KEYS.SprootDB).sensors.getByIdAsync(createdSensorId);
            assert.equal(saved.name, before.body["content"].data[0].name);
          });

          it("should return 400 for an empty address", async () => {
            const response = await request(server)
              .patch(`/api/v2/sensors/${createdSensorId}`)
              .send({ address: "" })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], ["address must not be empty"]);
            assert.equal(app.get("sensorList").sensors[createdSensorId].address, "0x76");
          });

          it("should apply changed calibration points", async () => {
            await request(server)
              .patch(`/api/v2/sensors/${createdSensorId}`)
              .send({ lowCalibrationPoint: 12000, highCalibrationPoint: 23000 })
              .expect(200);

            const response = await request(server)
              .get(`/api/v2/sensors/${createdSensorId}`)
              .expect(200);
            const [sensor] = response.body["content"].data;
            assert.equal(sensor.lowCalibrationPoint, 12000);
            assert.equal(sensor.highCalibrationPoint, 23000);
          });

          it("should clear calibration points, and accept the sensor as it is returned", async () => {
            const sensorPath = `/api/v2/sensors/${createdSensorId}`;
            await request(server)
              .patch(sensorPath)
              .send({ lowCalibrationPoint: null, highCalibrationPoint: null })
              .expect(200);

            const response = await request(server).get(sensorPath).expect(200);
            const [sensor] = response.body["content"].data;
            assert.isNull(sensor.lowCalibrationPoint);
            assert.isNull(sensor.highCalibrationPoint);
            await request(server).patch(sensorPath).send(sensor).expect(200);
          });

          describe("host and pin", () => {
            let subcontrollerId: number;
            let sensorId: number;

            beforeEach(async () => {
              const subcontroller = await request(server)
                .post("/api/v2/subcontrollers")
                .send({ name: "Sensor Host", hostName: "sensor-host.local" })
                .expect(201);
              subcontrollerId = subcontroller.body["content"].data.id;
              const sensor = await request(server)
                .post("/api/v2/sensors")
                .send({
                  name: "Hosted Sensor",
                  model: "ESP32_ADS1115",
                  subcontrollerId,
                  address: "0x4A",
                  pin: "1",
                  color: "#82c91e",
                })
                .expect(201);
              sensorId = sensor.body["content"].data.id;
            });

            afterEach(async () => {
              await request(server).delete(`/api/v2/sensors/${sensorId}`).expect(200);
              await request(server).delete(`/api/v2/subcontrollers/${subcontrollerId}`).expect(200);
            });

            const getSensorAsync = async () =>
              (await request(server).get(`/api/v2/sensors/${sensorId}`).expect(200)).body["content"]
                .data[0];

            it("should keep them when they are not sent", async () => {
              await request(server)
                .patch(`/api/v2/sensors/${sensorId}`)
                .send({ name: "Renamed" })
                .expect(200);

              const sensor = await getSensorAsync();
              assert.equal(sensor.name, "Renamed");
              assert.equal(sensor.subcontrollerId, subcontrollerId);
              assert.equal(sensor.pin, "1");
            });

            it("should drop them when the new model does not use them", async () => {
              const response = await request(server)
                .patch(`/api/v2/sensors/${sensorId}`)
                .send({ model: "BME280", address: "0x77" })
                .expect(200);
              validateMiddlewareValues(response);
              assert.isNull(response.body["content"].data.subcontrollerId);
              assert.isNull(response.body["content"].data.pin);

              const sensor = await getSensorAsync();
              assert.equal(sensor.model, "BME280");
              assert.equal(sensor.address, "0x77");
              assert.isNull(sensor.subcontrollerId);
              assert.isNull(sensor.pin);
              assert.containsAllKeys(sensor.units, ["humidity", "pressure", "temperature"]);

              const stored = (await app.get(DI_KEYS.SprootDB).sensors.getAllAsync()).find(
                (row: { id: number }) => row.id === sensorId,
              );
              assert.equal(stored.model, "BME280");
              assert.isNull(stored.subcontrollerId);
              assert.isNull(stored.pin);
            });

            it("should apply a new address and pin", async () => {
              const change = { address: "0x4B", pin: "3" };
              await request(server).patch(`/api/v2/sensors/${sensorId}`).send(change).expect(200);

              assert.deepInclude(await getSensorAsync(), change);
            });

            it("should return 400 when null is sent and the model needs them", async () => {
              const response = await request(server)
                .patch(`/api/v2/sensors/${sensorId}`)
                .send({ subcontrollerId: null, pin: null })
                .expect(400);
              validateMiddlewareValues(response);
              assert.deepEqual(response.body["error"]["details"], [
                "Missing required field: subcontrollerId",
                "Missing required field: pin",
              ]);
              const sensor = await getSensorAsync();
              assert.equal(sensor.subcontrollerId, subcontrollerId);
              assert.equal(sensor.pin, "1");
            });
          });
        });

        describe("DELETE", async () => {
          it("should return 200", async () => {
            assert.lengthOf(Object.keys(app.get("sensorList").sensors), 5);
            const response = await request(server)
              .delete(`/api/v2/sensors/${createdSensorId}`)
              .expect(200);
            validateMiddlewareValues(response);
            assert.lengthOf(Object.keys(app.get("sensorList").sensors), 4);
          });

          it("should queue the sensor's history for purging", async () => {
            const queue = await app.get(DI_KEYS.SprootDB).historyPurge.getQueueAsync();
            assert.isTrue(
              queue.some(
                (entry: { historyTable: string; deviceId: number }) =>
                  entry.historyTable === "sensor_data" && entry.deviceId === createdSensorId,
              ),
            );
          });

          it("should return 404 for a sensor that was already deleted", async () => {
            const response = await request(server)
              .delete(`/api/v2/sensors/${createdSensorId}`)
              .expect(404);
            validateMiddlewareValues(response);
          });

          it("should return 404 for the deleted sensor's data", async () => {
            const response = await request(server)
              .get(`/api/v2/sensors/${createdSensorId}/data`)
              .query({
                "timeRange.start": new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
                "timeRange.end": new Date().toISOString(),
              })
              .expect(404);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              `Sensor with ID ${createdSensorId} not found.`,
            ]);
          });
        });
      });
    });

    describe("ReadingTypes", async () => {
      describe("GET", async () => {
        it("should return 200", async () => {
          const response = await request(server).get("/api/v2/sensors/reading-types").expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.deepEqual(content, {
            data: {
              humidity: "%rH",
              pressure: "hPa",
              temperature: "°C",
              moisture: "%",
              voltage: "V",
            },
          });
        });
      });
    });

    describe("SupportedModels", async () => {
      describe("GET", async () => {
        it("should return 200", async () => {
          const response = await request(server)
            .get("/api/v2/sensors/supported-models")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.deepEqual(content.data, {
            BME280: "BME280",
            DS18B20: "DS18B20",
            ADS1115: "ADS1115",
            CAPACITIVE_MOISTURE_SENSOR: "Capacitive Moisture Sensor",
            ESP32_ADS1115: "ESP32 ADS1115",
            ESP32_BME280: "ESP32 BME280",
            ESP32_CAPACITIVE_MOISTURE_SENSOR: "ESP32 Capacitive Moisture Sensor",
            ESP32_DS18B20: "ESP32 DS18B20",
          });
        });
      });

      it("should read an id the way it was validated", async () => {
        await request(server).delete("/api/v2/sensors/1e9").expect(404);
        await request(server).patch("/api/v2/sensors/1e9").send({ name: "Renamed" }).expect(404);
        const response = await request(server).get("/api/v2/sensors/1e0").expect(200);
        assert.equal(response.body["content"].data[0].id, 1);
      });

      describe("AvailableDevices", async () => {
        it("should return static BME280 options", async () => {
          const response = await request(server)
            .get("/api/v2/sensors/available-devices/BME280")
            .expect(200);

          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.deepEqual(content.data, [
            {
              alias: null,
              address: "0x77",
              pins: null,
              subcontrollerId: null,
              externalId: null,
            },
          ]);
        });

        it("should include used devices when they are not filtered out", async () => {
          const response = await request(server)
            .get("/api/v2/sensors/available-devices/BME280?filterUsed=false")
            .expect(200);

          assert.deepEqual(
            response.body["content"].data.map(({ address }: { address: string }) => address),
            ["0x76", "0x77"],
          );
        });

        describe("errors", () => {
          const sandbox = sinon.createSandbox();

          afterEach(() => sandbox.restore());

          it("should return 400 for a model or subcontroller that is not valid", async () => {
            for (const path of ["UNKNOWN", "ESP32_ADS1115?subcontrollerId=first"]) {
              const response = await request(server)
                .get(`/api/v2/sensors/available-devices/${path}`)
                .expect(400);
              validateMiddlewareValues(response);
              assert.equal(response.body["error"].name, "Bad Request");
            }
          });

          it("should return 503 when the subcontrollers cannot be read", async () => {
            const sprootDB = app.get(DI_KEYS.SprootDB) as ISprootDB;
            sandbox.stub(sprootDB.subcontrollers, "getAllAsync").rejects(new Error("no database"));

            const response = await request(server)
              .get("/api/v2/sensors/available-devices/ESP32_ADS1115")
              .expect(503);

            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"], {
              name: "Service Unavailable",
              url: "/api/v2/sensors/available-devices/ESP32_ADS1115",
              details: ["no database"],
            });
          });

          it("should return 503 when the 1-Wire bus cannot be read", async () => {
            sandbox.stub(DS18B20, "getAddressesAsync").rejects(new Error("no bus"));

            const response = await request(server)
              .get("/api/v2/sensors/available-devices/DS18B20")
              .expect(503);

            assert.deepEqual(response.body["error"].details, ["no bus"]);
          });
        });
      });
    });
  });
});
