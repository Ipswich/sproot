import { AvailableDevices, AvailableDevicesQuery } from "@sproot/common/api/v2/Schemas";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { readQuery } from "../../shared/readQuery";
import { OutputList } from "../../../../outputs/list/OutputList";

export async function getAvailableDevices(
  request: Request,
  response: Response,
): Promise<SuccessResponse<AvailableDevices> | ErrorResponse> {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  let getAvailableIdentifiersResponse: SuccessResponse<AvailableDevices> | ErrorResponse;

  const { address, filterUsed = true, subcontrollerId } = readQuery<AvailableDevicesQuery>(request);

  try {
    const pins = outputList.getAvailableDevices(
      request.params["model"] as string,
      address,
      filterUsed,
      subcontrollerId,
    );
    getAvailableIdentifiersResponse = {
      statusCode: 200,
      content: {
        data: await pins,
      },
      ...response.locals["defaultProperties"],
    };
  } catch (e) {
    getAvailableIdentifiersResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(e as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return getAvailableIdentifiersResponse;
}
