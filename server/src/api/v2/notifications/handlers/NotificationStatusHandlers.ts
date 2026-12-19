import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { INotificationDeliveryStatus } from "@sproot/common/notifications/INotificationDestination";
import { ISprootDB } from "../../../../database/ISprootDB";
import { AppriseClient } from "../../../../notifications/AppriseClient";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";

const RECENT_FAILURE_WINDOW_MS = 86_400_000;

/**
 * Possible statusCodes: 200, 401, 503
 */
export async function getAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<INotificationDeliveryStatus> | ErrorResponse> {
  const appriseClient: AppriseClient | null = req.app.get(DI_KEYS.AppriseClient) ?? null;
  const sprootDB = req.app.get(DI_KEYS.SprootDB) as ISprootDB;
  try {
    const [reachable, failures, destinations] = await Promise.all([
      appriseClient == null ? Promise.resolve(null) : appriseClient.isReachableAsync(),
      sprootDB.notificationDeliveries.getFailureSummaryAsync(
        new Date(Date.now() - RECENT_FAILURE_WINDOW_MS),
      ),
      sprootDB.notificationDestinations.getAllAsync(),
    ]);
    const names = new Map(destinations.map((destination) => [destination.id, destination.name]));
    const data: INotificationDeliveryStatus = {
      enabled: appriseClient != null,
      reachable,
      recentFailures: failures.map((failure) => ({
        notificationDestinationId: failure.notificationDestinationId,
        name: names.get(failure.notificationDestinationId) ?? "",
        count: failure.count,
        lastFailedAt: failure.lastFailedAt.toISOString(),
      })),
    };
    return { statusCode: 200, content: { data }, ...res.locals["defaultProperties"] };
  } catch (error) {
    return {
      statusCode: 503,
      error: {
        name: "Service Unreachable",
        url: req.originalUrl,
        details: [(error as Error).message],
      },
      ...res.locals["defaultProperties"],
    };
  }
}
