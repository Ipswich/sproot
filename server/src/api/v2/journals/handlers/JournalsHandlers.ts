import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { JournalService } from "../../../../journals/JournalService";
import {
  Journal,
  JournalCreate,
  JournalTagAssignment,
  JournalUpdate,
  JournalWithTags,
} from "@sproot/common/api/v2/Schemas";
import { toJournalResponse, toJournalWithTagsResponse } from "../toJournalResponse";

/**
 * Possible statusCodes: 200, 400, 404, 503
 */
export async function getAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<JournalWithTags[]> | ErrorResponse> {
  let response: SuccessResponse<JournalWithTags[]> | ErrorResponse;
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;
  const journalId = req.params["journalId"] ? Number(req.params["journalId"]) : undefined;

  try {
    const results = await journalService.journalManager.getJournalsAsync(journalId);
    if (journalId !== undefined && results.length == 0) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal with ID ${journalId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
    } else {
      response = {
        statusCode: 200,
        content: {
          data: results.map(toJournalWithTagsResponse),
        },
        ...res.locals["defaultProperties"],
      };
    }
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [`Failed to retrieve journals: ${(error as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}

export async function addAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<Journal> | ErrorResponse> {
  let response: SuccessResponse<Journal> | ErrorResponse;
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;
  const { title, description, icon, color }: JournalCreate = req.body;

  const startDate = new Date();
  try {
    const newId = await journalService.journalManager.createJournalAsync(
      title,
      description ?? null,
      icon ?? null,
      color ?? null,
      startDate,
    );

    response = {
      statusCode: 201,
      content: {
        data: toJournalResponse({
          id: newId,
          title,
          description: description ?? null,
          icon: icon ?? null,
          color: color ?? null,
          archived: false,
          archivedAt: null,
          createdAt: startDate.toISOString(),
          editedAt: startDate.toISOString(),
        }),
      },
      ...res.locals["defaultProperties"],
    };
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [`Failed to create Journal: ${(error as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}

/** Possible statusCodes: 200, 400, 404, 503 */
export async function updateAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<Journal> | ErrorResponse> {
  let response: SuccessResponse<Journal> | ErrorResponse;
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;

  const journalId = Number(req.params["journalId"]);

  try {
    const existingJournal = await journalService.journalManager.getJournalsAsync(journalId);
    if (!existingJournal || existingJournal.length === 0) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal with ID ${journalId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    const { journal } = existingJournal[0]!;
    const body: JournalUpdate = req.body;
    const archived = body.archived ?? journal.archived;
    if (archived && journal.archived) {
      response = {
        statusCode: 400,
        error: {
          name: "Bad Request",
          url: req.originalUrl,
          details: ["Journal is archived; archive must be false to make changes."],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    const title = body.title ?? journal.title;
    const description =
      body.description === undefined ? journal.description : body.description || null;
    const icon = body.icon === undefined ? journal.icon : body.icon || null;
    const color = body.color === undefined ? journal.color : body.color || null;

    // existingJournal contains ISO formatted timestamps for responses
    const createdAtIso = journal.createdAt;
    const editedAtIso = new Date().toISOString();
    const archivedAt =
      archived === true && !journal.archived
        ? editedAtIso
        : archived === false && journal.archived
          ? null
          : journal.archivedAt;

    await journalService.journalManager.updateJournalAsync({
      id: journalId,
      title,
      description,
      icon,
      color,
      archived,
      createdAt: createdAtIso,
      editedAt: editedAtIso,
      archivedAt: archivedAt,
    });

    response = {
      statusCode: 200,
      content: {
        data: toJournalResponse({
          id: journalId,
          title,
          description,
          icon,
          color,
          archived,
          createdAt: createdAtIso,
          editedAt: editedAtIso,
          archivedAt,
        }),
      },
      ...res.locals["defaultProperties"],
    };
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [`Failed to update Journal: ${(error as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}

/** Possible statusCodes: 200, 400, 404, 503 */
export async function deleteAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  let response: SuccessResponse<string> | ErrorResponse;
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;

  const journalId = Number(req.params["journalId"]);

  try {
    const existingJournal = await journalService.journalManager.getJournalsAsync(journalId);
    if (!existingJournal || existingJournal.length === 0) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal with ID ${journalId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    await journalService.journalManager.deleteJournalAsync(journalId);
    response = {
      statusCode: 200,
      content: {
        data: `Journal with ID ${journalId} successfully deleted.`,
      },
      ...res.locals["defaultProperties"],
    };
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [`Failed to delete Journal with ID ${journalId}: ${(error as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}

/** Possible statusCodes: 200, 400, 404, 503 */
export async function addTagAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  let response: SuccessResponse<string> | ErrorResponse;
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;
  const journalId = Number(req.params["journalId"]);
  const { tagId }: JournalTagAssignment = req.body;

  try {
    const existingJournal = await journalService.journalManager.getJournalsAsync(journalId);
    if (!existingJournal || existingJournal.length === 0) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal with ID ${journalId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    if (existingJournal[0]!.tags.some((t) => t.id === tagId)) {
      response = {
        statusCode: 200,
        content: {
          data: `Journal with ID ${journalId} already has tag with ID ${tagId}.`,
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    const tagExists = await journalService.journalTagManager
      .getTagsAsync()
      .then((tags) => tags.some((t) => t.id === tagId));
    if (!tagExists) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Tag with ID ${tagId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    await journalService.journalManager.addTagAsync(journalId, tagId);
    response = {
      statusCode: 200,
      content: {
        data: `Tag with ID ${tagId} added to journal with ID ${journalId}.`,
      },
      ...res.locals["defaultProperties"],
    };
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [
          `Failed to add tag with ID ${tagId} to journal with ID ${journalId}: ${
            (error as Error).message
          }`,
        ],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}

/** Possible statusCodes: 200, 400, 404, 503 */
export async function removeTagAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  let response: SuccessResponse<string> | ErrorResponse;
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;
  const journalId = Number(req.params["journalId"]);
  const tagId = Number(req.params["tagId"]);

  try {
    const existingJournal = await journalService.journalManager.getJournalsAsync(journalId);
    if (!existingJournal || existingJournal.length === 0) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal with ID ${journalId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    if (!existingJournal[0]!.tags.some((t) => t.id === tagId)) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [
            `Journal with ID ${journalId} does not have tag with ID ${tagId} and cannot be removed.`,
          ],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    await journalService.journalManager.removeTagAsync(journalId, tagId);
    response = {
      statusCode: 200,
      content: {
        data: `Tag with ID ${tagId} removed from journal with ID ${journalId}.`,
      },
      ...res.locals["defaultProperties"],
    };
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [
          `Failed to remove tag with ID ${tagId} from journal with ID ${journalId}: ${
            (error as Error).message
          }`,
        ],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}
