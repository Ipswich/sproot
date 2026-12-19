import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/api/v2/Responses";
import { SDBNotificationDelivery } from "@sproot/common/database/SDBNotificationDelivery";
import {
  INotificationDelivery,
  isNotificationDeliveryStatus,
  NOTIFICATION_DELIVERY_STATUSES,
} from "@sproot/common/notifications/NotificationDelivery";
import { ISprootDB } from "../../../../database/ISprootDB";
import type { NotificationDeliveryQuery } from "../../../../database/repositories/notifications/INotificationDeliveriesRepository";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

export function toApiDelivery(delivery: SDBNotificationDelivery): INotificationDelivery {
  return {
    ...delivery,
    nextAttemptAt: delivery.nextAttemptAt.toISOString(),
    createdAt: delivery.createdAt.toISOString(),
    sentAt: delivery.sentAt?.toISOString() ?? null,
  };
}

/** Request validation, when enabled, has already converted numeric values to numbers. */
function parseQuery(query: Request["query"]): {
  query: NotificationDeliveryQuery;
  errors: string[];
} {
  const errors: string[] = [];
  const result: NotificationDeliveryQuery = { limit: DEFAULT_LIMIT };

  const destinationId = query["notificationDestinationId"];
  if (destinationId !== undefined) {
    if (/^\d+$/.test(String(destinationId))) {
      result.notificationDestinationId = parseInt(String(destinationId), 10);
    } else {
      errors.push("notificationDestinationId must be a positive integer.");
    }
  }

  const status = query["status"];
  if (status !== undefined) {
    if (isNotificationDeliveryStatus(status)) {
      result.status = status;
    } else {
      errors.push(`status must be one of ${NOTIFICATION_DELIVERY_STATUSES.join(", ")}.`);
    }
  }

  const limit = query["limit"];
  if (limit !== undefined) {
    const parsed = /^\d+$/.test(String(limit)) ? parseInt(String(limit), 10) : NaN;
    if (parsed >= 1 && parsed <= MAX_LIMIT) {
      result.limit = parsed;
    } else {
      errors.push(`limit must be an integer from 1 to ${MAX_LIMIT}.`);
    }
  }

  return { query: result, errors };
}

/**
 * Possible statusCodes: 200, 400, 401, 503
 */
export async function getAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const { query, errors } = parseQuery(request.query);
  if (errors.length > 0) {
    return {
      statusCode: 400,
      error: { name: "Bad Request", url: request.originalUrl, details: errors },
      ...response.locals["defaultProperties"],
    };
  }

  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  try {
    const deliveries = await sprootDB.notificationDeliveries.getAsync(query);
    return {
      statusCode: 200,
      content: { data: deliveries.map(toApiDelivery) },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return {
      statusCode: 503,
      error: {
        name: "Service Unreachable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
}
