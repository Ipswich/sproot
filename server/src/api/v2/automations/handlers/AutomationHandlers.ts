import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { AutomationService } from "../../../../automation/AutomationService";
import { Automation, AutomationCreate, AutomationUpdate } from "@sproot/common/api/v2/Schemas";
import { ISprootDB } from "../../../../database/ISprootDB";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { toAutomationResponse } from "../toAutomationResponse";

/**
 * Possible statusCodes: 200, 401, 503
 */
export async function getAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<Automation[]> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const automationService = request.app.get(DI_KEYS.AutomationService) as
    AutomationService | undefined;
  let automationResponse: SuccessResponse<Automation[]> | ErrorResponse;
  try {
    const automations = automationService
      ? automationService.getAutomations().map(toAutomationResponse)
      : (await sprootDB.automations.getAllAsync()).map(toAutomationResponse);
    automationResponse = {
      statusCode: 200,
      content: {
        data: automations,
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    automationResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return automationResponse;
}

/**
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function getByIdAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<Automation> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const automationService = request.app.get(DI_KEYS.AutomationService) as
    AutomationService | undefined;
  let automationResponse: SuccessResponse<Automation> | ErrorResponse;
  try {
    const automationId = Number(request.params["automationId"]);
    const automation = automationService
      ? automationService.getAutomations().find((candidate) => candidate.id === automationId)
      : (await sprootDB.automations.getByIdAsync(automationId))[0];
    if (automation == null) {
      return {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Automation with Id ${request.params["automationId"]} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
    }
    automationResponse = {
      statusCode: 200,
      content: {
        data: toAutomationResponse(automation),
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    automationResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return automationResponse;
}

/**
 * Possible statusCodes: 201, 400, 401, 503
 */
export async function addAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<Automation> | ErrorResponse> {
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  const { name, operator }: AutomationCreate = request.body;
  let addAutomationResponse: SuccessResponse<Automation> | ErrorResponse;

  try {
    const createdAutomationId = await automationService.addAutomationAsync(name, operator);
    addAutomationResponse = {
      statusCode: 201,
      content: {
        data: toAutomationResponse({
          id: createdAutomationId,
          name,
          operator,
          enabled: true,
        }),
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    addAutomationResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return addAutomationResponse;
}

/**
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function updateAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<Automation> | ErrorResponse> {
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const body: AutomationUpdate = request.body;
  let updateAutomationResponse: SuccessResponse<Automation> | ErrorResponse;
  try {
    const automation = (
      await sprootDB.automations.getByIdAsync(Number(request.params["automationId"]))
    )[0];
    if (automation == null) {
      updateAutomationResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Automation with Id ${request.params["automationId"]} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
      return updateAutomationResponse;
    }

    automation.name = body.name ?? automation.name;
    automation.operator = body.operator ?? automation.operator;
    automation.enabled = body.enabled ?? automation.enabled;
    await automationService.updateAutomationAsync(
      Number(request.params["automationId"]),
      automation.name,
      automation.operator,
      automation.enabled,
    );
    const isTriggered = automationService
      .getAutomations()
      .some(({ id, isTriggered }) => id === automation.id && isTriggered);
    updateAutomationResponse = {
      statusCode: 200,
      content: {
        data: toAutomationResponse({ ...automation, isTriggered }),
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    updateAutomationResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return updateAutomationResponse;
}

/**
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function deleteAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  let deleteAutomationResponse: SuccessResponse<string> | ErrorResponse;

  try {
    const automation = await sprootDB.automations.getByIdAsync(
      Number(request.params["automationId"]),
    );
    if (automation.length == 0) {
      deleteAutomationResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Automation with Id ${request.params["automationId"]} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
      return deleteAutomationResponse;
    }

    await automationService.deleteAutomationAsync(Number(request.params["automationId"]));

    deleteAutomationResponse = {
      statusCode: 200,
      content: {
        data: "Automation deleted successfully.",
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    deleteAutomationResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return deleteAutomationResponse;
}
