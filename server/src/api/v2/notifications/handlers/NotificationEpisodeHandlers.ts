import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/api/v2/Responses";
import { SDBNotificationEpisode } from "@sproot/common/database/SDBNotificationEpisode";
import { INotificationEpisode } from "@sproot/common/notifications/NotificationEpisode";
import { ISprootDB } from "../../../../database/ISprootDB";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import type { NotificationEpisodeQuery } from "../../../../database/repositories/notifications/INotificationEpisodesRepository";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

export function toApiEpisode(episode: SDBNotificationEpisode): INotificationEpisode {
  return {
    id: episode.id,
    notificationActionId: episode.notificationActionId,
    triggeredAt: episode.triggeredAt.toISOString(),
    triggerConditions: episode.triggerConditions,
    notifiedAt: episode.notifiedAt?.toISOString() ?? null,
    lastNotifiedAt: episode.lastNotifiedAt?.toISOString() ?? null,
    resolvedAt: episode.resolvedAt?.toISOString() ?? null,
    resolveConditions: episode.resolveConditions,
    endReason: episode.endReason,
    unknownSince: episode.unknownSince?.toISOString() ?? null,
  };
}

function parseQuery(query: Request["query"]): {
  query: NotificationEpisodeQuery;
  errors: string[];
} {
  const errors: string[] = [];
  const result: NotificationEpisodeQuery = { limit: DEFAULT_LIMIT };

  const actionId = query["notificationActionId"];
  if (actionId !== undefined) {
    if (typeof actionId === "string" && /^\d+$/.test(actionId)) {
      result.notificationActionId = parseInt(actionId, 10);
    } else {
      errors.push("notificationActionId must be a positive integer.");
    }
  }

  const open = query["open"];
  if (open !== undefined) {
    if (open === "true" || open === "false") {
      result.open = open === "true";
    } else {
      errors.push("open must be true or false.");
    }
  }

  const limit = query["limit"];
  if (limit !== undefined) {
    const parsed = typeof limit === "string" && /^\d+$/.test(limit) ? parseInt(limit, 10) : NaN;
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
    const episodes = await sprootDB.notificationEpisodes.getAsync(query);
    return {
      statusCode: 200,
      content: { data: episodes.map(toApiEpisode) },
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
