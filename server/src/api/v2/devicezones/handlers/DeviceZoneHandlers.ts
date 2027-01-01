import winston from "winston";
import { OutputList } from "../../../../outputs/list/OutputList";
import { SensorList } from "../../../../sensors/list/SensorList";
import { DeviceZone, DeviceZoneCreate, DeviceZoneUpdate } from "@sproot/common/api/v2/Schemas";
import { Request, Response } from "express";
import { ISprootDB } from "../../../../database/ISprootDB";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { toDeviceZoneResponse } from "../toDeviceZoneResponse";

export async function getAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<DeviceZone[]> | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  let response: SuccessResponse<DeviceZone[]> | ErrorResponse;
  try {
    const results = await sprootDB.deviceZones.getAllAsync();
    response = {
      statusCode: 200,
      content: {
        data: results.map(toDeviceZoneResponse),
      },
      ...res.locals["defaultProperties"],
    };
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [`Failed to retrieve device zones: ${(error as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}

export async function addAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<DeviceZone> | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  let response: SuccessResponse<DeviceZone> | ErrorResponse;
  try {
    const { name }: DeviceZoneCreate = req.body;
    const newDeviceZone = await sprootDB.deviceZones.addAsync(name);
    response = {
      statusCode: 201,
      content: {
        data: toDeviceZoneResponse({ id: newDeviceZone, name }),
      },
      ...res.locals["defaultProperties"],
    };
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [`Failed to add device zone: ${(error as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}

export async function updateAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<DeviceZone> | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  let response: SuccessResponse<DeviceZone> | ErrorResponse;
  try {
    const id = Number(req.params["deviceZoneId"]);
    const { name }: DeviceZoneUpdate = req.body;

    const existingDeviceZone = (await sprootDB.deviceZones.getAllAsync()).find(
      (zone) => zone.id === id,
    );
    if (existingDeviceZone == null) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Device zone with ID ${id} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    existingDeviceZone.name = name;
    await sprootDB.deviceZones.updateAsync(existingDeviceZone);
    response = {
      statusCode: 200,
      content: {
        data: toDeviceZoneResponse(existingDeviceZone),
      },
      ...res.locals["defaultProperties"],
    };
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [`Failed to update device zone: ${(error as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}

export async function deleteAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  let response: SuccessResponse<string> | ErrorResponse;
  try {
    const id = Number(req.params["deviceZoneId"]);
    const rowsDeleted = await sprootDB.deviceZones.deleteAsync(id);
    if (rowsDeleted === 0) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Device zone with ID ${id} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }
    await refreshDevicesAsync(req);
    response = {
      statusCode: 200,
      content: {
        data: `Device zone with ID ${id} successfully deleted.`,
      },
      ...res.locals["defaultProperties"],
    };
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [`Failed to delete device zone: ${(error as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}

/** Makes the running sensors and outputs drop a deleted zone. The zone stays deleted when this fails. */
async function refreshDevicesAsync(req: Request): Promise<void> {
  const logger: winston.Logger = req.app.get(DI_KEYS.Logger);
  const sensorList: SensorList = req.app.get(DI_KEYS.SensorList);
  const outputList: OutputList = req.app.get(DI_KEYS.OutputList);
  const results = await Promise.allSettled([
    sensorList.regenerateAsync(),
    outputList.regenerateAsync(),
  ]);
  for (const result of results) {
    if (result.status === "rejected") {
      logger.error("Could not refresh devices after deleting a device zone", {
        err: result.reason,
      });
    }
  }
}
