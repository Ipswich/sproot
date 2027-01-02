import { SystemStatus } from "@sproot/common/api/v2/Schemas";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { DI_KEYS } from "../../../utils/DependencyInjectionConstants";
import { DatabaseStatusError, SystemStatusMonitor } from "../../../system/StatusMonitor";
import { toSystemStatusResponse } from "./toSystemStatusResponse";
import { error, serviceUnavailable } from "../ResponseHelpers";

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
  } catch (err) {
    const message = "Failed to retrieve system status";
    return err instanceof DatabaseStatusError
      ? serviceUnavailable(request, response, message, err)
      : error(request, response, 500, "Internal Server Error", [
          `${message}: ${(err as Error).message}`,
        ]);
  }
}
