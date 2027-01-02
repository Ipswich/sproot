import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { JournalService } from "../../../../journals/JournalService";
import { toJournalTagResponse } from "../toJournalTagResponse";
import { TagNameTakenError } from "../../../../database/repositories/journals/tags/TagNameTakenError";
import { error, serviceUnavailable } from "../../ResponseHelpers";
import {
  JournalTag as JournalTagResponse,
  JournalTagCreate,
  JournalTagUpdate,
} from "@sproot/common/api/v2/Schemas";
import { JournalTag } from "../../../../journals/JournalTag";

/**
 * Possible statusCodes: 200, 503
 */
export async function getAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<JournalTagResponse[]> | ErrorResponse> {
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;
  let response: SuccessResponse<JournalTagResponse[]> | ErrorResponse;
  try {
    const results = await journalService.journalTagManager.getTagsAsync();
    response = {
      statusCode: 200,
      content: { data: results.map(toJournalTagResponse) },
      ...res.locals["defaultProperties"],
    };
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [`Failed to retrieve journal tags: ${(error as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}

/**
 * Possible statusCodes: 201, 400, 409, 503
 */
export async function addAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<JournalTagResponse> | ErrorResponse> {
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;
  let response: SuccessResponse<JournalTagResponse> | ErrorResponse;
  try {
    const { name, color }: JournalTagCreate = req.body;
    const newId = await journalService.journalTagManager.createTagAsync(name, color ?? null);
    response = {
      statusCode: 201,
      content: { data: toJournalTagResponse({ id: newId, name: name, color: color ?? null }) },
      ...res.locals["defaultProperties"],
    };
  } catch (err) {
    response =
      err instanceof TagNameTakenError
        ? error(req, res, 409, "Conflict", [err.message])
        : serviceUnavailable(req, res, "Failed to create journal tag", err);
  }
  return response;
}

/**
 * Possible statusCodes: 200, 400, 404, 409, 503
 */
export async function updateAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<JournalTagResponse> | ErrorResponse> {
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;
  let response: SuccessResponse<JournalTagResponse> | ErrorResponse;
  try {
    const tagId = Number(req.params["tagId"]);
    const tag: JournalTagUpdate = req.body;
    const existing = (await journalService.journalTagManager.getTagsAsync()).find(
      (t) => t.id === tagId,
    );
    if (!existing) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal tag with ID ${tagId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    const updated: JournalTag = {
      id: tagId,
      name: tag.name ?? existing.name,
      color: tag.color === undefined ? existing.color : tag.color,
    };

    await journalService.journalTagManager.updateTagAsync(updated);
    response = {
      statusCode: 200,
      content: { data: toJournalTagResponse(updated) },
      ...res.locals["defaultProperties"],
    };
  } catch (err) {
    response =
      err instanceof TagNameTakenError
        ? error(req, res, 409, "Conflict", [err.message])
        : serviceUnavailable(req, res, "Failed to update journal tag", err);
  }
  return response;
}

/**
 * Possible statusCodes: 200, 400, 404, 503
 */
export async function deleteAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;
  let response: SuccessResponse<string> | ErrorResponse;
  try {
    const tagId = Number(req.params["tagId"]);
    const existing = (await journalService.journalTagManager.getTagsAsync()).find(
      (t) => t.id === tagId,
    );
    if (!existing) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal tag with ID ${tagId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    await journalService.journalTagManager.deleteTagAsync(tagId);
    response = {
      statusCode: 200,
      content: { data: `Journal tag with ID ${tagId} deleted.` },
      ...res.locals["defaultProperties"],
    };
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [`Failed to delete journal tag: ${(error as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}
