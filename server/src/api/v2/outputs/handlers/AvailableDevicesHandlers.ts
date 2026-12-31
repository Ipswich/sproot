import { AvailableDevices } from "@sproot/common/api/v2/Schemas";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { OutputList } from "../../../../outputs/list/OutputList";
import { Models } from "@sproot/common/outputs/Models";

export async function getAvailableDevices(
  request: Request,
  response: Response,
): Promise<SuccessResponse<AvailableDevices> | ErrorResponse> {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  let getAvailableIdentifiersResponse: SuccessResponse<AvailableDevices> | ErrorResponse;

  const errorDetails: string[] = [];
  if (request.params["model"] == undefined) {
    errorDetails.push("Model cannot be undefined.");
  }
  if (errorDetails.length > 0) {
    getAvailableIdentifiersResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: errorDetails,
      },
      ...response.locals["defaultProperties"],
    };
    return getAvailableIdentifiersResponse;
  }

  try {
    if ((Object.values(Models) as string[]).includes(request.params["model"]! as string)) {
      const pins = outputList.getAvailableDevices(
        request.params["model"]! as string,
        request.query["address"] as string,
        request.query["filterUsed"] !== "false",
        request.query["subcontrollerId"] != null
          ? parseInt(request.query["subcontrollerId"] as string, 10)
          : undefined,
      );
      getAvailableIdentifiersResponse = {
        statusCode: 200,
        content: {
          data: await pins,
        },
        ...response.locals["defaultProperties"],
      };
    } else {
      getAvailableIdentifiersResponse = {
        statusCode: 400,
        error: {
          name: "Bad Request",
          url: request.originalUrl,
          details: [
            `Model '${request.params["model"]}' not recognized, supported models are: ${Object.values(Models).join(", ")}`,
          ],
        },
        ...response.locals["defaultProperties"],
      };
    }
  } catch (e) {
    getAvailableIdentifiersResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: [`${e}`],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return getAvailableIdentifiersResponse;
}
