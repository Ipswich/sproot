import { AvailableDevices, AvailableDevicesQuery } from "@sproot/common/api/v2/Schemas";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { SensorList } from "../../../../sensors/list/SensorList";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { readQuery } from "../../shared/readQuery";

export async function getAvailableDevices(
  request: Request,
  response: Response,
): Promise<SuccessResponse<AvailableDevices> | ErrorResponse> {
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;

  const { address, filterUsed = true, subcontrollerId } = readQuery<AvailableDevicesQuery>(request);

  try {
    const devices = await sensorList.getAvailableDevices(
      request.params["model"] as string,
      address,
      filterUsed,
      subcontrollerId,
    );

    return {
      statusCode: 200,
      content: {
        data: devices,
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
}
