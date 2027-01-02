import { Request, Response } from "express";
import { assert } from "chai";
import sinon from "sinon";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { AvailableDevices } from "@sproot/common/api/v2/Schemas";
import { Models } from "@sproot/common/sensors/Models";
import { SensorList } from "../../../../sensors/list/SensorList";
import { getAvailableDevices } from "../handlers/AvailableDevicesHandlers";

describe("sensors AvailableDevicesHandlers.ts tests", () => {
  const originalUrl = "/api/v2/sensors/available-devices/ESP32_ADS1115";
  const defaultProperties = { timestamp: new Date().toISOString(), requestId: "1234" };
  const response = { locals: { defaultProperties } } as unknown as Response;
  let list: sinon.SinonStubbedInstance<SensorList>;

  const createRequest = (query: Record<string, unknown> = {}) =>
    ({
      app: { get: (_dependency: string) => list },
      params: { model: Models.ESP32_ADS1115 },
      query,
      originalUrl,
    }) as unknown as Request;

  beforeEach(() => {
    list = sinon.createStubInstance(SensorList);
  });

  it("returns a 200 and the devices that match the query", async () => {
    const devices: AvailableDevices = [
      { alias: "Shelf", address: "0x48", pins: ["0"], subcontrollerId: 1, externalId: null },
    ];
    list.getAvailableDevices.resolves(devices);

    const success = (await getAvailableDevices(
      createRequest({ address: "0x48", filterUsed: false, subcontrollerId: 1 }),
      response,
    )) as SuccessResponse<AvailableDevices>;

    assert.deepEqual(success, {
      statusCode: 200,
      content: { data: devices },
      ...defaultProperties,
    });
    sinon.assert.calledOnceWithExactly(
      list.getAvailableDevices,
      Models.ESP32_ADS1115,
      "0x48",
      false,
      1,
    );
  });

  it("returns a 200 and an empty list when there are no devices", async () => {
    list.getAvailableDevices.resolves([]);

    const success = (await getAvailableDevices(
      createRequest(),
      response,
    )) as SuccessResponse<AvailableDevices>;

    assert.equal(success.statusCode, 200);
    assert.deepEqual(success.content?.data, []);
    sinon.assert.calledOnceWithExactly(
      list.getAvailableDevices,
      Models.ESP32_ADS1115,
      undefined,
      true,
      undefined,
    );
  });

  it("returns a 503 when the lookup fails", async () => {
    list.getAvailableDevices.rejects(new Error("connection refused"));

    const error = (await getAvailableDevices(createRequest(), response)) as ErrorResponse;

    assert.deepEqual(error, {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: originalUrl,
        details: ["connection refused"],
      },
      ...defaultProperties,
    });
  });
});
