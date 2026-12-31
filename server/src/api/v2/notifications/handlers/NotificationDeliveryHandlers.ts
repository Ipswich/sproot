import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { NotificationDelivery } from "@sproot/common/api/v2/Schemas";
import { ISprootDB } from "../../../../database/ISprootDB";
import type { NotificationDeliveryQuery } from "../../../../database/repositories/notifications/INotificationDeliveriesRepository";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { serviceUnavailable, success } from "../../ResponseHelpers";
import { toNotificationDeliveryResponse } from "../toNotificationDeliveryResponse";

/**
 * Possible statusCodes: 200, 400, 401, 503
 */
export async function getAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<NotificationDelivery[]> | ErrorResponse> {
  const query = request.query as unknown as NotificationDeliveryQuery;
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  try {
    const deliveries = await sprootDB.notificationDeliveries.getAsync(query);
    return success(response, 200, deliveries.map(toNotificationDeliveryResponse));
  } catch (error) {
    return serviceUnavailable(
      request,
      response,
      "Failed to retrieve notification deliveries",
      error,
    );
  }
}
