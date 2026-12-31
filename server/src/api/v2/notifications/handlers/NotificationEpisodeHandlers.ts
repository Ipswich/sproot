import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { NotificationEpisode } from "@sproot/common/api/v2/Schemas";
import { ISprootDB } from "../../../../database/ISprootDB";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { badRequest, serviceUnavailable, success } from "../../ResponseHelpers";
import { toNotificationEpisodeResponse } from "../toNotificationEpisodeResponse";
import type { NotificationEpisodeQuery } from "../../../../database/repositories/notifications/INotificationEpisodesRepository";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

/** Request validation, when enabled, has already converted the values to numbers and booleans. */
function parseQuery(query: Request["query"]): {
  query: NotificationEpisodeQuery;
  errors: string[];
} {
  const errors: string[] = [];
  const result: NotificationEpisodeQuery = { limit: DEFAULT_LIMIT };

  const actionId = query["notificationActionId"];
  if (actionId !== undefined) {
    if (/^\d+$/.test(String(actionId))) {
      result.notificationActionId = parseInt(String(actionId), 10);
    } else {
      errors.push("notificationActionId must be a positive integer.");
    }
  }

  const open = query["open"];
  if (open !== undefined) {
    if (String(open) === "true" || String(open) === "false") {
      result.open = String(open) === "true";
    } else {
      errors.push("open must be true or false.");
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
): Promise<SuccessResponse<NotificationEpisode[]> | ErrorResponse> {
  const { query, errors } = parseQuery(request.query);
  if (errors.length > 0) {
    return badRequest(request, response, errors);
  }

  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  try {
    const episodes = await sprootDB.notificationEpisodes.getAsync(query);
    return success(response, 200, episodes.map(toNotificationEpisodeResponse));
  } catch (error) {
    return serviceUnavailable(request, response, "Failed to retrieve notification episodes", error);
  }
}
