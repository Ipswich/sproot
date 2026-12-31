import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { NotificationEpisode } from "@sproot/common/api/v2/Schemas";
import { ISprootDB } from "../../../../database/ISprootDB";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { serviceUnavailable, success } from "../../ResponseHelpers";
import { toNotificationEpisodeResponse } from "../toNotificationEpisodeResponse";
import type { NotificationEpisodeQuery } from "../../../../database/repositories/notifications/INotificationEpisodesRepository";

/**
 * Possible statusCodes: 200, 400, 401, 503
 */
export async function getAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<NotificationEpisode[]> | ErrorResponse> {
  const query = request.query as unknown as NotificationEpisodeQuery;
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  try {
    const episodes = await sprootDB.notificationEpisodes.getAsync(query);
    return success(response, 200, episodes.map(toNotificationEpisodeResponse));
  } catch (error) {
    return serviceUnavailable(request, response, "Failed to retrieve notification episodes", error);
  }
}
