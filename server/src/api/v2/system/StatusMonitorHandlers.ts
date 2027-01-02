import { SystemStatus } from "@sproot/common/api/v2/Schemas";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { DI_KEYS } from "../../../utils/DependencyInjectionConstants";
import { SystemStatusMonitor } from "../../../system/StatusMonitor";
import { toSystemStatusResponse } from "./toSystemStatusResponse";

export async function systemStatusMonitorHandlerAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<SystemStatus> | ErrorResponse> {
  const systemStatusMonitor = request.app.get(DI_KEYS.SystemStatusMonitor) as SystemStatusMonitor;

  try {
    const stats = await systemStatusMonitor.getStatusAsync();
    return {
      statusCode: 200,
      content: {
        data: toSystemStatusResponse(stats),
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return {
      statusCode: 500,
      error: {
        name: "Internal Server Error",
        url: request.originalUrl,
        details: [`Failed to retrieve system status: ${(error as Error).message}`],
      },
      ...response.locals["defaultProperties"],
    };
  }
}
