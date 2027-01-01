import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { ISprootDB } from "../../../../database/ISprootDB";
import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { SDBDeviceZone } from "@sproot/common/database/SDBDeviceZone";
import { getAsync, addAsync, updateAsync, deleteAsync } from "../handlers/DeviceZoneHandlers";
import { assert } from "chai";
import sinon from "sinon";

describe("DeviceZoneHandlers.ts", function () {
  describe("getAsync", function () {
    it("should return a 200 and a list of device zones", async function () {
      const deviceZones = {
        getAllAsync: sinon.stub().resolves([
          { id: 1, name: "Zone 1" },
          { id: 2, name: "Zone 2" },
        ]),
        addAsync: sinon.stub().resolves(0),
        updateAsync: sinon.stub().resolves(),
        deleteAsync: sinon.stub().resolves(1),
      };
      const mockSprootDb = { deviceZones } as unknown as ISprootDB;
      const mockRequest = {
        app: {
          get: () => mockSprootDb,
        },
        originalUrl: "/api/v2/device-zones",
      } as unknown as Request;

      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const success = (await getAsync(mockRequest, mockResponse)) as SuccessResponse<
        SDBDeviceZone[]
      >;

      assert.equal(success.statusCode, 200);
      assert.isArray(success.content!.data);
      assert.lengthOf(success.content!.data, 2);
      assert.equal((success.content!.data as SDBDeviceZone[])[0]!.name, "Zone 1");
      assert.equal((success.content!.data as SDBDeviceZone[])[1]!.name, "Zone 2");
    });

    it("should return a 503 and an error message", async function () {
      const deviceZones = {
        getAllAsync: sinon.stub().rejects(new Error("Database error")),
        addAsync: sinon.stub().resolves(0),
        updateAsync: sinon.stub().resolves(),
        deleteAsync: sinon.stub().resolves(1),
      };
      const mockSprootDb = { deviceZones } as unknown as ISprootDB;
      const mockRequest = {
        app: {
          get: () => mockSprootDb,
        },
        originalUrl: "/api/v2/device-zones",
      } as unknown as Request;

      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const error = (await getAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 503);
      assert.equal(error.error!.name, "Service Unavailable");
      assert.include(error.error!.details![0]!, "Failed to retrieve device zones: Database error");
    });
  });

  describe("addAsync", function () {
    it("should return a 201 and the new deviceId", async function () {
      const deviceZones = {
        getAllAsync: sinon.stub().resolves([]),
        addAsync: sinon.stub().resolves(1),
        updateAsync: sinon.stub().resolves(),
        deleteAsync: sinon.stub().resolves(1),
      };
      const mockSprootDb = { deviceZones } as unknown as ISprootDB;
      const mockRequest = {
        app: {
          get: () => mockSprootDb,
        },
        body: {
          name: "New Zone",
        },
        originalUrl: "/api/v2/device-zones",
      } as unknown as Request;

      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse<SDBDeviceZone>;

      assert.equal(success.statusCode, 201);
      assert.equal(success.content!.data.id, 1);
      assert.equal(success.content!.data.name, "New Zone");
    });

    it("should return a 503 and an error message", async function () {
      const deviceZones = {
        getAllAsync: sinon.stub().resolves([]),
        addAsync: sinon.stub().rejects(new Error("Database error")),
        updateAsync: sinon.stub().resolves(),
        deleteAsync: sinon.stub().resolves(1),
      };
      const mockSprootDb = { deviceZones } as unknown as ISprootDB;
      const mockRequest = {
        app: {
          get: () => mockSprootDb,
        },
        body: {
          name: "New Zone",
        },
        originalUrl: "/api/v2/device-zones",
      } as unknown as Request;

      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 503);
      assert.equal(error.error!.name, "Service Unavailable");
      assert.include(error.error!.details![0]!, "Failed to add device zone: Database error");
    });
  });

  describe("updateAsync", function () {
    it("should return a 200 and the updated device zone", async function () {
      const deviceZones = {
        getAllAsync: sinon.stub().resolves([{ id: 1, name: "Old Zone" } as SDBDeviceZone]),
        addAsync: sinon.stub().resolves(0),
        updateAsync: sinon.stub().resolves(),
        deleteAsync: sinon.stub().resolves(1),
      };
      const mockSprootDb = { deviceZones } as unknown as ISprootDB;
      const mockRequest = {
        app: {
          get: () => mockSprootDb,
        },
        params: {
          deviceZoneId: "1",
        },
        body: {
          name: "Updated Zone",
        },
        originalUrl: "/api/v2/device-zones/1",
      } as unknown as Request;

      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const success = (await updateAsync(
        mockRequest,
        mockResponse,
      )) as SuccessResponse<SDBDeviceZone>;

      assert.equal(success.statusCode, 200);
      assert.equal(success.content!.data.id, 1);
      assert.equal(success.content!.data.name, "Updated Zone");
    });

    it("should return a 404 and an error message", async function () {
      const deviceZones = {
        getAllAsync: sinon.stub().resolves([]),
        addAsync: sinon.stub().resolves(0),
        updateAsync: sinon.stub().resolves(),
        deleteAsync: sinon.stub().resolves(1),
      };
      const mockSprootDb = { deviceZones } as unknown as ISprootDB;
      const mockRequest = {
        app: {
          get: () => mockSprootDb,
        },
        params: {
          deviceZoneId: "1",
        },
        body: {
          name: "Updated Zone",
        },
        originalUrl: "/api/v2/device-zones/1",
      } as unknown as Request;

      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const error = (await updateAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 404);
      assert.equal(error.error!.name, "Not Found");
      assert.include(error.error!.details![0]!, "Device zone with ID 1 not found.");
    });

    it("should return a 503 and an error message", async function () {
      const deviceZones = {
        getAllAsync: sinon.stub().resolves([{ id: 1, name: "Old Zone" } as SDBDeviceZone]),
        addAsync: sinon.stub().resolves(0),
        updateAsync: sinon.stub().rejects(new Error("Database error")),
        deleteAsync: sinon.stub().resolves(1),
      };
      const mockSprootDb = { deviceZones } as unknown as ISprootDB;
      const mockRequest = {
        app: {
          get: () => mockSprootDb,
        },
        params: {
          deviceZoneId: "1",
        },
        body: {
          name: "Updated Zone",
        },
        originalUrl: "/api/v2/device-zones/1",
      } as unknown as Request;

      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const error = (await updateAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 503);
      assert.equal(error.error!.name, "Service Unavailable");
      assert.include(error.error!.details![0]!, "Failed to update device zone: Database error");
    });
  });

  describe("deleteAsync", function () {
    const deleteZoneAsync = (refreshSensorsAsync: sinon.SinonStub) => {
      const logger = { error: sinon.stub() };
      const refreshOutputsAsync = sinon.stub().resolves();
      const dependencies: Record<string, unknown> = {
        [DI_KEYS.SprootDB]: { deviceZones: { deleteAsync: sinon.stub().resolves(1) } },
        [DI_KEYS.SensorList]: { regenerateAsync: refreshSensorsAsync },
        [DI_KEYS.OutputList]: { regenerateAsync: refreshOutputsAsync },
        [DI_KEYS.Logger]: logger,
      };
      const request = {
        app: { get: (key: string) => dependencies[key] },
        params: { deviceZoneId: "1" },
        originalUrl: "/api/v2/device-zones/1",
      } as unknown as Request;
      const response = { locals: { defaultProperties: {} } } as unknown as Response;
      return { result: deleteAsync(request, response), refreshOutputsAsync, logger };
    };

    it("should return a 200 and refresh the sensors and outputs", async function () {
      const refreshSensorsAsync = sinon.stub().resolves();
      const { result, refreshOutputsAsync, logger } = deleteZoneAsync(refreshSensorsAsync);
      const success = (await result) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.equal(success.content!.data, "Device zone with ID 1 successfully deleted.");
      sinon.assert.calledOnce(refreshSensorsAsync);
      sinon.assert.calledOnce(refreshOutputsAsync);
      sinon.assert.notCalled(logger.error);
    });

    it("should return a 200 and log the error when a refresh fails", async function () {
      const { result, refreshOutputsAsync, logger } = deleteZoneAsync(
        sinon.stub().rejects(new Error("Database error")),
      );

      assert.equal((await result).statusCode, 200);
      sinon.assert.calledOnce(refreshOutputsAsync);
      sinon.assert.calledOnce(logger.error);
    });

    it("should return a 404 when nothing was deleted", async function () {
      const mockSprootDb = { deviceZones: { deleteAsync: sinon.stub().resolves(0) } };
      const mockRequest = {
        app: { get: () => mockSprootDb },
        params: { deviceZoneId: "9" },
        originalUrl: "/api/v2/device-zones/9",
      } as unknown as Request;
      const mockResponse = { locals: { defaultProperties: {} } } as unknown as Response;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 404);
      assert.deepEqual(error.error.details, ["Device zone with ID 9 not found."]);
    });

    it("should return a 503 and an error message", async function () {
      const deviceZones = {
        getAllAsync: sinon.stub().resolves([]),
        addAsync: sinon.stub().resolves(0),
        updateAsync: sinon.stub().resolves(),
        deleteAsync: sinon.stub().rejects(new Error("Database error")),
      };
      const mockSprootDb = { deviceZones } as unknown as ISprootDB;
      const mockRequest = {
        app: {
          get: () => mockSprootDb,
        },
        params: {
          deviceZoneId: "1",
        },
        originalUrl: "/api/v2/device-zones/1",
      } as unknown as Request;

      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 503);
      assert.equal(error.error!.name, "Service Unavailable");
      assert.include(error.error!.details![0]!, "Failed to delete device zone: Database error");
    });
  });
});
