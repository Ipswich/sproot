import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { JournalService } from "../../../../journals/JournalService";
import {
  JournalEntry,
  JournalEntryCreate,
  JournalEntryUpdate,
  JournalEntryWithTags,
  JournalTagAssignment,
} from "@sproot/common/api/v2/Schemas";
import { SDBJournalEntry } from "@sproot/common/database/SDBJournalEntry";
import { SDBJournalEntryTag } from "@sproot/common/database/SDBJournalEntryTag";
import { toJournalEntryResponse, toJournalEntryWithTagsResponse } from "../toJournalEntryResponse";
import { toDbDate, isoToDb } from "../../../../utils/dateUtils";

/** Request validation has converted the value to a boolean and filled in the default. */
function readWithContent(req: Request): boolean {
  return (req.query as unknown as { withContent: boolean }).withContent;
}

/**
 * Possible statusCodes: 200, 400, 404, 503
 */
export async function getByJournalIdAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<JournalEntryWithTags[]> | ErrorResponse> {
  let response: SuccessResponse<JournalEntryWithTags[]> | ErrorResponse;
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;
  const journalId = Number(req.params["journalId"]);
  const withContent = readWithContent(req);

  try {
    let results: { entry: SDBJournalEntry; tags: SDBJournalEntryTag[] }[] = [];
    const doesJournalExist = await journalService.journalManager.getJournalsAsync(journalId);
    if (!doesJournalExist || doesJournalExist.length === 0) {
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
      results = await journalService.entryManager.getAsync(journalId, undefined, withContent);
      response = {
        statusCode: 200,
        content: {
          data: results.map(toJournalEntryWithTagsResponse),
        },
        ...res.locals["defaultProperties"],
      };
    }
    return response;
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [`Failed to retrieve journal entries: ${(error as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}

/**
 * Possible statusCodes: 200, 400, 404, 503
 */
export async function getByEntryIdAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<JournalEntryWithTags[]> | ErrorResponse> {
  let response: SuccessResponse<JournalEntryWithTags[]> | ErrorResponse;
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;
  const entryId = Number(req.params["entryId"]);
  const withContent = readWithContent(req);

  try {
    let results: { entry: SDBJournalEntry; tags: SDBJournalEntryTag[] }[] = [];
    results = await journalService.entryManager.getAsync(undefined, entryId, withContent);
    if (results.length == 0) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal Entry with ID ${entryId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
    } else {
      response = {
        statusCode: 200,
        content: {
          data: results.map(toJournalEntryWithTagsResponse),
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
        details: [`Failed to retrieve journal entries: ${(error as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}

export async function addAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<JournalEntry> | ErrorResponse> {
  let response: SuccessResponse<JournalEntry> | ErrorResponse;
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;
  const journalId = Number(req.params["journalId"]);
  const { content, title }: JournalEntryCreate = req.body;

  try {
    const doesJournalExist = await journalService.journalManager.getJournalsAsync(journalId);
    if (!doesJournalExist || doesJournalExist.length === 0) {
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

    const createdAt = new Date();
    const newId = await journalService.entryManager.createAsync(
      journalId,
      content,
      title,
      createdAt,
    );

    response = {
      statusCode: 201,
      content: {
        data: toJournalEntryResponse({
          id: newId,
          journalId,
          title: title ?? null,
          content,
          createdAt: createdAt.toISOString(),
          editedAt: createdAt.toISOString(),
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
        details: [`Failed to create Journal Entry: ${(error as Error).message}`],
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
): Promise<SuccessResponse<JournalEntry> | ErrorResponse> {
  let response: SuccessResponse<JournalEntry> | ErrorResponse;
  const journalService = req.app.get(DI_KEYS.JournalService) as JournalService;

  const entryId = Number(req.params["entryId"]);

  try {
    const existingEntry = await journalService.entryManager.getAsync(undefined, entryId);
    if (!existingEntry || existingEntry.length === 0) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal Entry with ID ${entryId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    const { entry } = existingEntry[0]!;
    const body: JournalEntryUpdate = req.body;
    const content = body.content ?? entry.content!;
    const title = body.title === undefined ? entry.title : body.title;

    const editedAt = new Date();
    await journalService.entryManager.updateAsync({
      id: entryId,
      journalId: entry.journalId,
      content,
      title,
      createdAt: isoToDb(entry.createdAt)!,
      editedAt: toDbDate(editedAt),
    } as SDBJournalEntry);

    response = {
      statusCode: 200,
      content: {
        data: toJournalEntryResponse({
          id: entryId,
          journalId: entry.journalId,
          content,
          title,
          createdAt: entry.createdAt,
          editedAt: editedAt.toISOString(),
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
        details: [`Failed to update Journal Entry: ${(error as Error).message}`],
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

  const entryId = Number(req.params["entryId"]);

  try {
    const existingEntry = await journalService.entryManager.getAsync(undefined, entryId, false);
    if (!existingEntry || existingEntry.length === 0) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal Entry with ID ${entryId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }
    await journalService.entryManager.deleteAsync(entryId);
    response = {
      statusCode: 200,
      content: {
        data: `Journal Entry with ID ${entryId} successfully deleted.`,
      },
      ...res.locals["defaultProperties"],
    };
  } catch (error) {
    response = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: req.originalUrl,
        details: [`Failed to delete Journal Entry with ID ${entryId}: ${(error as Error).message}`],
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

  const entryId = Number(req.params["entryId"]);
  const { tagId }: JournalTagAssignment = req.body;

  try {
    const existingEntry = await journalService.entryManager.getAsync(undefined, entryId, false);
    if (!existingEntry || existingEntry.length === 0) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal Entry with ID ${entryId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    if (existingEntry[0]!.tags.some((t) => t.id === tagId)) {
      response = {
        statusCode: 200,
        content: {
          data: `Journal Entry with ID ${entryId} already has tag with ID ${tagId}.`,
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    const existingTag = await journalService.entryTagManager.getTagsAsync();
    if (!existingTag.find((t) => t.id === tagId)) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal Entry Tag with ID ${tagId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    await journalService.entryManager.addTagAsync(entryId, tagId);
    response = {
      statusCode: 200,
      content: {
        data: `Tag with ID ${tagId} successfully added to Journal Entry with ID ${entryId}.`,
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
          `Failed to add tag with ID ${tagId} to Journal Entry with ID ${entryId}: ${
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

  const entryId = Number(req.params["entryId"]);
  const tagId = Number(req.params["tagId"]);

  try {
    const existingEntry = await journalService.entryManager.getAsync(undefined, entryId, false);
    if (!existingEntry || existingEntry.length === 0) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [`Journal Entry with ID ${entryId} not found.`],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    if (!existingEntry[0]!.tags.some((t) => t.id === tagId)) {
      response = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: req.originalUrl,
          details: [
            `Journal Entry with ID ${entryId} does not have tag with ID ${tagId} and cannot be removed.`,
          ],
        },
        ...res.locals["defaultProperties"],
      };
      return response;
    }

    await journalService.entryManager.removeTagAsync(entryId, tagId);
    response = {
      statusCode: 200,
      content: {
        data: `Tag with ID ${tagId} successfully removed from Journal Entry with ID ${entryId}.`,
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
          `Failed to remove tag with ID ${tagId} from Journal Entry with ID ${entryId}: ${
            (error as Error).message
          }`,
        ],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
}
