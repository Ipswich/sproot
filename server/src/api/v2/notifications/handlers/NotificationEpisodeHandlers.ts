import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { NotificationEpisode, NotificationEpisodesQuery } from "@sproot/common/api/v2/Schemas";
import { ISprootDB } from "../../../../database/ISprootDB";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { readQuery } from "../../shared/readQuery";
import { serviceUnavailable, success } from "../../ResponseHelpers";
import { toNotificationEpisodeResponse } from "../toNotificationEpisodeResponse";

/**
 * Possible statusCodes: 200, 400, 401, 503
 */
export async function getAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<NotificationEpisode[]> | ErrorResponse> {
  const query = readQuery<NotificationEpisodesQuery, "limit">(request);
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  try {
    const episodes = await sprootDB.notificationEpisodes.getAsync(query);
    return success(response, 200, episodes.map(toNotificationEpisodeResponse));
  } catch (error) {
    return serviceUnavailable(request, response, "Failed to retrieve notification episodes", error);
  }
}
