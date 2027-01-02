import { Request, Response } from "express";
import { assert } from "chai";
import { SensorList } from "../../../../sensors/list/SensorList";
import { addAsync, deleteAsync, get, updateAsync } from "../handlers/SensorHandlers";
import { SensorConfiguration } from "../../../../sensors/SensorConfiguration";
import { ISensorBase } from "../../../../sensors/base/ISensorBase";
import { toSensorResponse } from "../toSensorResponse";
import sinon from "sinon";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Models } from "@sproot/common/sensors/Models";
import { DeviceZoneNotFoundError } from "../../../../database/repositories/device-zones/IDeviceZonesRepository";
import { SubcontrollerNotFoundError } from "../../../../database/repositories/subcontrollers/ISubcontrollersRepository";

const DEFAULT_SETTINGS = {
  color: "#000000",
  subcontrollerId: null,
  pin: null,
  deviceZoneId: null,
  lowCalibrationPoint: null,
  highCalibrationPoint: null,
};
const NO_READINGS = { lastReading: {}, lastReadingTime: null, units: {} };

describe("SensorHandlers.ts tests", () => {
  describe("get", () => {
    let sensorList: sinon.SinonStubbedInstance<SensorList>;
    const sensorData: Record<string, ISensorBase> = {
      1: {
        ...DEFAULT_SETTINGS,
        id: 1,
        name: "test sensor 1",
        model: "BME280",
        address: "0x76",
        lastReading: { humidity: 50, pressure: 400, temperature: 25 },
        lastReadingTime: null,
        units: { temperature: "°C", humidity: "%", pressure: "hPa" },
      },
      2: {
        ...DEFAULT_SETTINGS,
        id: 2,
        name: "test sensor 2",
        model: "DS18B20",
        address: "28-00001",
        lastReading: { temperature: 25 },
        lastReadingTime: null,
        units: { temperature: "°C" },
      },
    };
    const mockResponse = {
      locals: {
        defaultProperties: {
          timestamp: new Date().toISOString(),
          requestId: "1234",
        },
      },
    } as unknown as Response;
    beforeEach(() => {
      sensorList = sinon.createStubInstance(SensorList);
      sinon.stub(sensorList, "sensorData").value(sensorData);
    });
    afterEach(() => {
      sinon.restore();
    });

    it("should return a 200 and one sensor", () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => sensorList,
        },
        params: { sensorId: 1 },
      } as unknown as Request;

      const success = get(mockRequest, mockResponse) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal((success.content?.data as Array<SensorConfiguration>).length, 1);
      assert.deepEqual(success.content?.data, [toSensorResponse(sensorData[1]!)]);
    });

    it("should return a 200 and all of the sensors", () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => sensorList,
        },
        params: {},
      } as unknown as Request;

      const success = get(mockRequest, mockResponse) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(
        (success.content?.data as Array<SensorConfiguration>).length,
        Object.keys(sensorData).length,
      );
      assert.deepEqual(success.content?.data, Object.values(sensorData).map(toSensorResponse));
    });

    it("should return a 404 and a 'Not Found' error", () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => sensorList,
        },
        originalUrl: "/api/v2/sensors/-1",
        params: { sensorId: "-1" },
      } as unknown as Request;
      const error = get(mockRequest, mockResponse) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Not Found");
      assert.equal(error.error.url, "/api/v2/sensors/-1");
      assert.equal(error.error["details"].at(0), "Sensor with ID -1 not found.");
    });
  });

  describe("addAsync", () => {
    let sensorList: sinon.SinonStubbedInstance<SensorList>;
    beforeEach(() => {
      sensorList = sinon.createStubInstance(SensorList);
      sensorList.addSensorAsync.resolves(7);
    });

    afterEach(() => {
      sinon.restore();
    });

    const mockResponse = {
      locals: {
        defaultProperties: {
          timestamp: new Date().toISOString(),
          requestId: "1234",
        },
      },
    } as unknown as Response;

    it("should return a 201 and add a new sensor", async () => {
      const newSensor = {
        name: "test sensor 4",
        model: Models.DS18B20,
        address: "28-00002",
        color: "#000000",
        subcontrollerId: null,
      } as SensorConfiguration;

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        body: newSensor,
      } as unknown as Request;

      const defaultFields = {
        deviceZoneId: null,
        lowCalibrationPoint: null,
        highCalibrationPoint: null,
      };
      let success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;

      assert.equal(success.statusCode, 201);
      assert.deepEqual(success.content?.data, {
        ...newSensor,
        ...defaultFields,
        pin: null,
        id: 7,
      });
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.isTrue(sensorList.addSensorAsync.calledOnce);
      assert.deepInclude(sensorList.addSensorAsync.firstCall.args[0], newSensor);
      assert.isNull(sensorList.addSensorAsync.firstCall.args[0].pin);

      newSensor.model = "CAPACITIVE_MOISTURE_SENSOR";
      newSensor.pin = "4";
      success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 201);
      assert.deepEqual(success.content?.data, { ...newSensor, ...defaultFields, id: 7 });
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.isTrue(sensorList.addSensorAsync.calledTwice);
      assert.deepEqual(sensorList.addSensorAsync.secondCall.args[0], {
        ...newSensor,
        ...defaultFields,
      });
    });

    it("should keep the device zone sent as a string or a number", async () => {
      for (const sentZoneId of ["2", 2]) {
        const mockRequest = {
          app: {
            get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
          },
          body: {
            name: "zoned sensor",
            model: Models.BME280,
            address: "0x76",
            color: "#000000",
            deviceZoneId: sentZoneId,
          },
        } as unknown as Request;

        const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;

        assert.equal(success.statusCode, 201);
        assert.strictEqual(sensorList.addSensorAsync.lastCall.args[0].deviceZoneId, 2);
      }
    });

    it("should store no device zone when the zone is cleared", async () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        body: {
          name: "unzoned sensor",
          model: Models.BME280,
          address: "0x76",
          color: "#000000",
          deviceZoneId: "",
        },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;

      assert.equal(success.statusCode, 201);
      assert.isNull(sensorList.addSensorAsync.firstCall.args[0].deviceZoneId);
    });

    it("should return a 400 for a blank name", async () => {
      const mockRequest = {
        app: { get: () => sensorList },
        originalUrl: "/api/v2/sensors",
        body: { name: " ", model: Models.BME280, address: "0x76", color: "#000000" },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], ["name must not be empty"]);
      assert.isTrue(sensorList.addSensorAsync.notCalled);
    });

    it("should return a 400 for a blank address", async () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        originalUrl: "/api/v2/sensors",
        body: {
          name: "bad sensor",
          model: Models.BME280,
          address: " ",
          color: "#000000",
        },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], ["Missing required field: address"]);
      assert.isTrue(sensorList.addSensorAsync.notCalled);
    });

    it("should return a 400 for an ESP32 model without a subcontroller", async () => {
      const mockRequest = {
        app: { get: () => sensorList },
        body: { name: "no host", model: Models.ESP32_BME280, address: "0x76", color: "#000000" },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], ["Missing required field: subcontrollerId"]);
      assert.isTrue(sensorList.addSensorAsync.notCalled);
    });

    it("should drop a host and pin that the model does not use", async () => {
      const mockRequest = {
        app: { get: () => sensorList },
        body: {
          name: "wired",
          model: Models.BME280,
          address: "0x76",
          color: "#000000",
          subcontrollerId: 3,
          pin: "1",
        },
      } as unknown as Request;

      const success = await addAsync(mockRequest, mockResponse);

      assert.equal(success.statusCode, 201);
      const added = sensorList.addSensorAsync.firstCall.args[0];
      assert.isNull(added.subcontrollerId);
      assert.isNull(added.pin);
    });

    it("should return a 400 when a model read from one pin has none", async () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        originalUrl: "/api/v2/sensors",
        body: { name: "no pin", model: Models.ADS1115, address: "0x48", color: "#000000" },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/sensors");
      assert.deepEqual(error.error["details"], ["Missing required field: pin"]);
      assert.isTrue(sensorList.addSensorAsync.notCalled);
    });

    it("should return a 400 for a device zone that does not exist", async () => {
      const mockRequest = {
        app: { get: () => sensorList },
        originalUrl: "/api/v2/sensors",
        body: {
          name: "test sensor",
          model: Models.BME280,
          address: "0x76",
          color: "#000000",
          deviceZoneId: 9,
        },
      } as unknown as Request;
      sensorList.addSensorAsync.rejects(new DeviceZoneNotFoundError(9));

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/sensors");
      assert.deepEqual(error.error["details"], ["Device zone with ID 9 not found."]);
    });

    it("should return a 400 for a subcontroller that does not exist", async () => {
      const mockRequest = {
        app: { get: () => sensorList },
        originalUrl: "/api/v2/sensors",
        body: {
          name: "test sensor",
          model: Models.ESP32_BME280,
          address: "0x76",
          color: "#000000",
          subcontrollerId: 9,
        },
      } as unknown as Request;
      sensorList.addSensorAsync.rejects(new SubcontrollerNotFoundError(9));

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/sensors");
      assert.deepEqual(error.error["details"], ["Subcontroller with ID 9 not found."]);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const newSensor = {
        name: "test sensor 4",
        model: "DS18B20",
        address: "28-00002",
        color: "#000000",
      } as SensorConfiguration;

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        originalUrl: "/api/v2/sensors",
        body: newSensor,
      } as unknown as Request;

      sensorList.addSensorAsync.rejects(new Error("DB Error"));

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.equal(error.error.url, "/api/v2/sensors");
      assert.deepEqual(error.error["details"], ["Failed to add sensor to database", "DB Error"]);
    });
  });

  describe("updateAsync", () => {
    let sensorList: sinon.SinonStubbedInstance<SensorList>;
    beforeEach(() => {
      sensorList = sinon.createStubInstance(SensorList);
      sensorList.updateSensorAsync.resolves();
    });

    afterEach(() => {
      sinon.restore();
    });

    const mockResponse = {
      locals: {
        defaultProperties: {
          timestamp: new Date().toISOString(),
          requestId: "1234",
        },
      },
    } as unknown as Response;

    it("should return a 200 and update an existing sensor", async () => {
      const updatedSensor: Record<string, ISensorBase> = {
        1: {
          ...DEFAULT_SETTINGS,
          ...NO_READINGS,
          id: 1,
          name: "test sensor 4",
          model: "DS18B20",
          address: "28-00002",
        },
      };
      sinon.stub(sensorList, "sensorData").value(updatedSensor);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        params: { sensorId: 1 },
        body: updatedSensor,
      } as unknown as Request;

      const success = (await updateAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.deepEqual(success.content?.data, updatedSensor[1]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.isTrue(sensorList.updateSensorAsync.calledOnceWithExactly(updatedSensor[1]!));
    });

    it("should keep a calibration point that is not sent and update other fields", async () => {
      const existingSensor = {
        ...DEFAULT_SETTINGS,
        ...NO_READINGS,
        id: 1,
        name: "test sensor 4",
        model: "DS18B20",
        address: "28-00002",
        color: "#000000",
        lowCalibrationPoint: 10,
        highCalibrationPoint: 90,
        deviceZoneId: 4,
      } satisfies ISensorBase;
      sinon.stub(sensorList, "sensorData").value({ 1: existingSensor });

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        params: { sensorId: 1 },
        body: {
          highCalibrationPoint: 75,
          deviceZoneId: 2,
        },
      } as unknown as Request;

      const success = (await updateAsync(mockRequest, mockResponse)) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.isTrue(sensorList.updateSensorAsync.calledOnce);
      assert.deepEqual(sensorList.updateSensorAsync.firstCall.args[0], {
        ...existingSensor,
        highCalibrationPoint: 75,
        deviceZoneId: 2,
      });
    });

    it("should clear a calibration point when null is sent", async () => {
      sinon.stub(sensorList, "sensorData").value({
        1: { ...existingZonedSensor(), lowCalibrationPoint: 10, highCalibrationPoint: 90 },
      });

      const response = await updateAsync(
        updateRequest({ lowCalibrationPoint: null }),
        mockResponse,
      );

      assert.equal(response.statusCode, 200);
      const saved = sensorList.updateSensorAsync.firstCall.args[0];
      assert.isNull(saved.lowCalibrationPoint);
      assert.equal(saved.highCalibrationPoint, 90);
    });

    const existingZonedSensor = (): ISensorBase => ({
      ...NO_READINGS,
      id: 1,
      name: "zoned sensor",
      model: Models.BME280,
      subcontrollerId: null,
      address: "0x76",
      color: "#000000",
      pin: null,
      deviceZoneId: 3,
      lowCalibrationPoint: null,
      highCalibrationPoint: null,
    });

    const updateRequest = (body: Record<string, unknown>) =>
      ({
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        originalUrl: "/api/v2/sensors/1",
        params: { sensorId: "1" },
        body,
      }) as unknown as Request;

    it("should keep the device zone when it is not sent", async () => {
      sinon.stub(sensorList, "sensorData").value({ 1: existingZonedSensor() });

      const success = (await updateAsync(
        updateRequest({ name: "renamed" }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.strictEqual(sensorList.updateSensorAsync.firstCall.args[0].deviceZoneId, 3);
    });

    it("should clear the device zone when null or an empty string is sent", async () => {
      sinon.stub(sensorList, "sensorData").get(() => ({ 1: existingZonedSensor() }));
      for (const sentZoneId of [null, ""]) {
        const success = (await updateAsync(
          updateRequest({ deviceZoneId: sentZoneId }),
          mockResponse,
        )) as SuccessResponse;

        assert.equal(success.statusCode, 200);
        assert.isNull(sensorList.updateSensorAsync.lastCall.args[0].deviceZoneId);
      }
    });

    const existingHostedSensor = (): ISensorBase => ({
      ...existingZonedSensor(),
      model: Models.ESP32_ADS1115,
      subcontrollerId: 7,
      address: "0x48",
      pin: "2",
    });

    it("should keep the host and pin when they are not sent", async () => {
      sinon.stub(sensorList, "sensorData").value({ 1: existingHostedSensor() });

      const success = await updateAsync(updateRequest({ name: "renamed" }), mockResponse);

      assert.equal(success.statusCode, 200);
      const updated = sensorList.updateSensorAsync.firstCall.args[0];
      assert.strictEqual(updated.subcontrollerId, 7);
      assert.strictEqual(updated.pin, "2");
    });

    it("should move the sensor to another host and pin", async () => {
      sinon.stub(sensorList, "sensorData").value({ 1: existingHostedSensor() });

      const success = await updateAsync(
        updateRequest({ subcontrollerId: 8, pin: "3" }),
        mockResponse,
      );

      assert.equal(success.statusCode, 200);
      const updated = sensorList.updateSensorAsync.firstCall.args[0];
      assert.strictEqual(updated.subcontrollerId, 8);
      assert.strictEqual(updated.pin, "3");
    });

    for (const [sent, hostAndPin] of Object.entries({
      "not sent": {},
      "sent as null": { subcontrollerId: null, pin: null },
      "sent with their old values": { subcontrollerId: 7, pin: "2" },
    })) {
      it(`should drop a host and pin the new model does not use when ${sent}`, async () => {
        sinon.stub(sensorList, "sensorData").value({ 1: existingHostedSensor() });

        const success = (await updateAsync(
          updateRequest({ model: Models.BME280, address: "0x76", ...hostAndPin }),
          mockResponse,
        )) as SuccessResponse;

        assert.equal(success.statusCode, 200);
        const expected = {
          ...existingHostedSensor(),
          model: Models.BME280,
          address: "0x76",
          subcontrollerId: null,
          pin: null,
        };
        assert.deepEqual(success.content?.data, expected);
        assert.deepEqual(sensorList.updateSensorAsync.firstCall.args[0], expected);
      });
    }

    it("should drop only the host when the new model still uses a pin", async () => {
      sinon.stub(sensorList, "sensorData").value({ 1: existingHostedSensor() });

      const success = await updateAsync(updateRequest({ model: Models.ADS1115 }), mockResponse);

      assert.equal(success.statusCode, 200);
      const updated = sensorList.updateSensorAsync.firstCall.args[0];
      assert.isNull(updated.subcontrollerId);
      assert.strictEqual(updated.pin, "2");
    });

    it("should return a 400 when the new model needs a host and pin that are not sent", async () => {
      sinon.stub(sensorList, "sensorData").value({ 1: existingZonedSensor() });

      const error = (await updateAsync(
        updateRequest({ model: Models.ESP32_ADS1115 }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], [
        "Missing required field: subcontrollerId",
        "Missing required field: pin",
      ]);
      assert.isTrue(sensorList.updateSensorAsync.notCalled);
    });

    it("should return a 400 when null is sent for a host or pin the model needs", async () => {
      const existingSensor = existingHostedSensor();
      sinon.stub(sensorList, "sensorData").value({ 1: existingSensor });

      const error = (await updateAsync(
        updateRequest({ subcontrollerId: null, pin: null }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], [
        "Missing required field: subcontrollerId",
        "Missing required field: pin",
      ]);
      assert.isTrue(sensorList.updateSensorAsync.notCalled);
      assert.deepEqual(existingSensor, existingHostedSensor());
    });

    it("should store a device zone sent as a string as a number", async () => {
      sinon.stub(sensorList, "sensorData").value({ 1: existingZonedSensor() });

      const success = (await updateAsync(
        updateRequest({ deviceZoneId: "5" }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.strictEqual(sensorList.updateSensorAsync.firstCall.args[0].deviceZoneId, 5);
    });

    it("should return a 400 for a blank name", async () => {
      const existingSensor = existingZonedSensor();
      sinon.stub(sensorList, "sensorData").value({ 1: existingSensor });

      const error = (await updateAsync(
        updateRequest({ name: " " }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], ["name must not be empty"]);
      assert.isTrue(sensorList.updateSensorAsync.notCalled);
      assert.deepEqual(existingSensor, existingZonedSensor());
    });

    it("should return a 400 for a blank address", async () => {
      const existingSensor = existingZonedSensor();
      sinon.stub(sensorList, "sensorData").value({ 1: existingSensor });

      const error = (await updateAsync(
        updateRequest({ address: " " }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/sensors/1");
      assert.deepEqual(error.error["details"], ["Missing required field: address"]);
      assert.isTrue(sensorList.updateSensorAsync.notCalled);
      assert.deepEqual(existingSensor, existingZonedSensor());
    });

    it("should return a 404 and a 'Not Found' error", async () => {
      const updatedSensor = {
        1: {
          id: 1,
          name: "test sensor 4",
          model: "DS18B20",
          address: "28-00002",
          color: "#000000",
        } as SensorConfiguration,
      };
      sinon.stub(sensorList, "sensorData").value(updatedSensor);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        originalUrl: "/api/v2/sensors/-1",
        params: { sensorId: -1 },
        body: updatedSensor,
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Not Found");
      assert.equal(error.error.url, "/api/v2/sensors/-1");
      assert.deepEqual(error.error["details"], ["Sensor with ID -1 not found."]);
      assert.isTrue(sensorList.updateSensorAsync.notCalled);
    });

    it("should return a 400 for a device zone that does not exist", async () => {
      sinon.stub(sensorList, "sensorData").value({ 1: existingZonedSensor() });
      sensorList.updateSensorAsync.rejects(new DeviceZoneNotFoundError(9));

      const error = (await updateAsync(
        updateRequest({ deviceZoneId: 9 }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/sensors/1");
      assert.deepEqual(error.error["details"], ["Device zone with ID 9 not found."]);
    });

    it("should return a 400 for a subcontroller that does not exist", async () => {
      sinon.stub(sensorList, "sensorData").value({ 1: existingZonedSensor() });
      sensorList.updateSensorAsync.rejects(new SubcontrollerNotFoundError(9));

      const error = (await updateAsync(
        updateRequest({ model: Models.ESP32_BME280, subcontrollerId: 9 }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/sensors/1");
      assert.deepEqual(error.error["details"], ["Subcontroller with ID 9 not found."]);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const updatedSensor = {
        1: {
          id: 1,
          name: "test sensor 4",
          model: "DS18B20",
          address: "28-00002",
          color: "#000000",
        } as SensorConfiguration,
      };
      sinon.stub(sensorList, "sensorData").value(updatedSensor);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        originalUrl: "/api/v2/sensors",
        params: { sensorId: 1 },
        body: updatedSensor,
      } as unknown as Request;

      sensorList.updateSensorAsync.rejects(new Error("DB Error"));

      const error = (await updateAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.equal(error.error.url, "/api/v2/sensors");
      assert.deepEqual(error.error["details"], [
        "Failed to update sensor in database.",
        "DB Error",
      ]);
    });
  });

  describe("deleteAsync", () => {
    let sensorList: sinon.SinonStubbedInstance<SensorList>;
    beforeEach(() => {
      sensorList = sinon.createStubInstance(SensorList);
      sensorList.deleteSensorAsync.resolves();
    });

    afterEach(() => {
      sinon.restore();
    });

    const mockResponse = {
      locals: {
        defaultProperties: {
          timestamp: new Date().toISOString(),
          requestId: "1234",
        },
      },
    } as unknown as Response;

    it("should return a 200 and delete an existing sensor", async () => {
      const deletedSensor = {
        1: {
          id: 1,
          name: "test sensor 4",
          model: "DS18B20",
          address: "28-00002",
          color: "#000000",
        } as SensorConfiguration,
      };
      sinon.stub(sensorList, "sensorData").value(deletedSensor);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        params: { sensorId: 1 },
      } as unknown as Request;

      const success = (await deleteAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.content?.data, "Sensor deleted successfully.");
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.isTrue(sensorList.deleteSensorAsync.calledOnceWithExactly(1));
    });

    it("should return a 404 and a 'Not Found' error", async () => {
      const deletedSensor = {
        1: {
          id: 1,
          name: "test sensor 4",
          model: "DS18B20",
          address: "28-00002",
          color: "#000000",
        } as SensorConfiguration,
      };
      sinon.stub(sensorList, "sensorData").value(deletedSensor);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        originalUrl: "/api/v2/sensors/-1",
        params: { sensorId: -1 },
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Not Found");
      assert.equal(error.error.url, "/api/v2/sensors/-1");
      assert.deepEqual(error.error["details"], ["Sensor with ID -1 not found."]);
      assert.isTrue(sensorList.deleteSensorAsync.notCalled);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const deletedSensor = {
        1: {
          id: 1,
          name: "test sensor 4",
          model: "DS18B20",
          address: "28-00002",
          color: "#000000",
        } as SensorConfiguration,
      };
      sinon.stub(sensorList, "sensorData").value(deletedSensor);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "sensorList" ? sensorList : undefined),
        },
        originalUrl: "/api/v2/sensors",
        params: { sensorId: 1 },
      } as unknown as Request;

      sensorList.deleteSensorAsync.rejects(new Error("DB Error"));

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.equal(error.error.url, "/api/v2/sensors");
      assert.deepEqual(error.error["details"], [
        "Failed to delete sensor from database.",
        "DB Error",
      ]);
      assert.isTrue(sensorList.deleteSensorAsync.calledOnceWithExactly(1));
    });
  });
});
