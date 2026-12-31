import { DeviceZone, DeviceZoneCreate, DeviceZoneUpdate } from "@sproot/common/api/v2/Schemas";
import { SDBDeviceZone } from "@sproot/common/database/SDBDeviceZone";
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
    const deviceZoneData: Partial<DeviceZoneCreate> = req.body;
    if (deviceZoneData.name == null || deviceZoneData.name === "") {
      response = {
        statusCode: 400,
        error: {
          name: "Bad Request",
          url: req.originalUrl,
          details: ["Device zone name is required."],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }
    const newDeviceZone = await sprootDB.deviceZones.addAsync(deviceZoneData.name);
    response = {
      statusCode: 201,
      content: {
        data: toDeviceZoneResponse({ id: newDeviceZone, name: deviceZoneData.name }),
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
    const { deviceZoneId } = req.params as { deviceZoneId: string | undefined };
    const deviceZoneData: Partial<DeviceZoneUpdate> = req.body;
    const errorMessages: string[] = [];

    if (deviceZoneData.name == null || deviceZoneData.name === "") {
      errorMessages.push("Device zone name is required.");
    }

    let existingDeviceZone: SDBDeviceZone | undefined;
    const deviceZoneIdAsInt = parseInt(deviceZoneId ?? "", 10);
    if (deviceZoneId == null || isNaN(deviceZoneIdAsInt)) {
      errorMessages.push("Valid device zone ID is required.");
    } else {
      existingDeviceZone = (await sprootDB.deviceZones.getAllAsync()).find(
        (dg) => dg.id === deviceZoneIdAsInt,
      );
    }
    if (existingDeviceZone == null) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Device zone with ID ${deviceZoneId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    if (errorMessages.length > 0) {
      response = {
        statusCode: 400,
        error: {
          name: "Bad Request",
          url: req.originalUrl,
          details: errorMessages,
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    existingDeviceZone.name = deviceZoneData.name ?? existingDeviceZone.name;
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
    const { deviceZoneId } = req.params as { deviceZoneId: string | undefined };
    if (deviceZoneId == null || isNaN(parseInt(deviceZoneId as string, 10))) {
      response = {
        statusCode: 400,
        error: {
          name: "Bad Request",
          url: req.originalUrl,
          details: ["Valid device zone ID is required."],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }
    const id = parseInt(deviceZoneId as string, 10);
    await sprootDB.deviceZones.deleteAsync(id);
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
