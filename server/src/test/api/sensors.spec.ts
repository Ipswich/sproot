import { assert } from "chai";
import request from "supertest";
import { validateMiddlewareValues } from "../utils";
import { app, server } from "../setup";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";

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

          it("should return 400 for an empty address", async () => {
            const response = await request(server)
              .patch(`/api/v2/sensors/${createdSensorId}`)
              .send({ address: "" })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "Missing required field: address",
            ]);
            assert.equal(app.get("sensorList").sensors[createdSensorId].address, "0x76");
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
      });
    });
  });
});
