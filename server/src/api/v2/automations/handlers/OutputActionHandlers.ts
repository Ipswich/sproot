import { ISprootDB } from "../../../../database/ISprootDB";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { OutputList } from "../../../../outputs/list/OutputList";
import { SensorList } from "../../../../sensors/list/SensorList";
import { AutomationService } from "../../../../automation/AutomationService";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { toOutputActionResponse } from "../toOutputActionResponse";
import {
  isOutputActionPrecedence,
  OutputActionPrecedence,
} from "@sproot/common/automation/OutputActionPrecedence";
import { curveEvents, parseOutputCurve } from "@sproot/common/automation/OutputCurve";
import { OutputRange, parseOutputRange } from "@sproot/common/automation/OutputRange";
import { OutputVariation, parseOutputVariation } from "@sproot/common/automation/OutputVariation";
import { OutputAction } from "@sproot/common/api/v2/Schemas";
import { SDBOutputAction } from "@sproot/common/database/SDBOutputAction";

const INVALID_PRECEDENCE = "Precedence must be one of: Normal, High, Emergency.";

/**
 * Possible statusCodes: 200, 401, 503
 */
export async function getAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<OutputAction[]> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  let automationResponse: SuccessResponse<OutputAction[]> | ErrorResponse;

  try {
    if (
      request.query["automationId"] != null &&
      !isNaN(parseInt(request.query["automationId"] as string))
    ) {
      const automations = await sprootDB.automations.actions.output.getAsync(
        parseInt(request.query["automationId"] as string),
      );
      automationResponse = {
        statusCode: 200,
        content: {
          data: automations.map(toOutputActionResponse),
        },
        ...response.locals["defaultProperties"],
      };
      return automationResponse;
    }

    const actions = await sprootDB.automations.actions.output.getAllAsync();
    automationResponse = {
      statusCode: 200,
      content: {
        data: actions.map(toOutputActionResponse),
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
): Promise<SuccessResponse<OutputAction> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  let automationResponse: SuccessResponse<OutputAction> | ErrorResponse;

  if (
    (request.params["outputActionId"] as string) == null ||
    isNaN(parseInt(request.params["outputActionId"] as string))
  ) {
    automationResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: ["Invalid or missing outputAction Id."],
      },
      ...response.locals["defaultProperties"],
    };
    return automationResponse;
  }

  try {
    const outputActionId = parseInt((request.params["outputActionId"] as string) ?? "");
    const automation = (
      await sprootDB.automations.actions.output.getOutputActionAsync(outputActionId)
    )[0];
    if (automation == null) {
      automationResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [
            `OutputAction with Id ${request.params["outputActionId"] as string} not found.`,
          ],
        },
        ...response.locals["defaultProperties"],
      };
      return automationResponse;
    }

    automationResponse = {
      statusCode: 200,
      content: {
        data: toOutputActionResponse(automation),
      },
      ...response.locals["defaultProperties"],
    };
    return automationResponse;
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
 * Possible statusCodes: 201, 400, 401, 404, 503
 */
export async function addAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<OutputAction> | ErrorResponse> {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  let automationResponse: SuccessResponse<OutputAction> | ErrorResponse;

  const automationId = parseInt(request.body["automationId"] ?? "");
  const outputId = parseInt(request.body["outputId"] ?? "");
  const precedence = (request.body["precedence"] ?? "Normal") as string;

  const invalidFields: string[] = [];
  if (isNaN(automationId)) {
    invalidFields.push("Invalid or missing automation Id.");
  }
  if (isNaN(outputId)) {
    invalidFields.push("Invalid or missing output Id.");
  } else if (outputList.outputs[outputId] == null) {
    automationResponse = {
      statusCode: 404,
      error: {
        name: "Not Found",
        url: request.originalUrl,
        details: ["Output not found."],
      },
      ...response.locals["defaultProperties"],
    };
    return automationResponse;
  }
  const { level, errors } = parseLevel(
    request.body,
    outputList.outputs[outputId]?.isPwm ? "pwm" : "onOff",
  );
  invalidFields.push(
    ...errors,
    ...checkLocation(level, automationService),
    ...checkSensor(level, sensorList),
  );
  if (level == null && errors.length === 0) {
    invalidFields.push("Invalid or missing value.");
  }
  const { range = null, errors: rangeErrors } = parseRange(request.body);
  invalidFields.push(...rangeErrors);
  const { variation = null, errors: variationErrors } = parseVariation(request.body);
  invalidFields.push(...variationErrors);
  if (!isOutputActionPrecedence(precedence)) {
    invalidFields.push(INVALID_PRECEDENCE);
  }
  if (level == null || invalidFields.length > 0) {
    automationResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: invalidFields,
      },
      ...response.locals["defaultProperties"],
    };
    return automationResponse;
  }

  try {
    const automation = (await sprootDB.automations.getByIdAsync(automationId))[0];
    if (automation == null) {
      automationResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: ["Automation not found."],
        },
        ...response.locals["defaultProperties"],
      };
      return automationResponse;
    }

    const outputActionId = await automationService.addOutputActionAsync(
      automationId,
      outputId,
      level.value,
      precedence as OutputActionPrecedence,
      level.curve,
      range,
      variation,
    );
    automationResponse = {
      statusCode: 201,
      content: {
        data: toOutputActionResponse({
          id: outputActionId,
          outputId,
          automationId,
          automationName: automation.name,
          ...level,
          range,
          variation,
          precedence: precedence as OutputActionPrecedence,
        }),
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
 * Changes the value or curve, the range, the variation, the precedence, or any of them together.
 * Setting a value removes the curve, and the other way around. A range or variation of null removes it.
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function updateAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<OutputAction> | ErrorResponse> {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  const errorResponse = (statusCode: number, name: string, details: string[]): ErrorResponse => ({
    statusCode,
    error: { name, url: request.originalUrl, details },
    ...response.locals["defaultProperties"],
  });

  const idParameter = request.params["outputActionId"] as string;
  if (!/^\d+$/.test(idParameter ?? "")) {
    return errorResponse(400, "Bad Request", ["Invalid or missing output action Id."]);
  }
  const outputActionId = parseInt(idParameter, 10);
  const notFound = () =>
    errorResponse(404, "Not Found", [`OutputAction with Id ${idParameter} not found.`]);

  try {
    const existing = (
      await sprootDB.automations.actions.output.getOutputActionAsync(outputActionId)
    )[0];
    if (existing == null) {
      return notFound();
    }

    const body = (request.body ?? {}) as Record<string, unknown>;
    const output = outputList.outputs[existing.outputId];
    const { level, errors } = parseLevel(body, output != null && !output.isPwm ? "onOff" : "pwm");
    errors.push(...checkLocation(level, automationService), ...checkSensor(level, sensorList));
    const changes: Partial<SDBOutputAction> = { ...level };

    const { range, errors: rangeErrors } = parseRange(body);
    errors.push(...rangeErrors);
    if (range !== undefined) {
      changes.range = range;
    }

    const { variation, errors: variationErrors } = parseVariation(body);
    errors.push(...variationErrors);
    if (variation !== undefined) {
      changes.variation = variation;
    }

    const precedence = body["precedence"];
    if (precedence != null) {
      if (typeof precedence === "string" && isOutputActionPrecedence(precedence)) {
        changes.precedence = precedence;
      } else {
        errors.push(INVALID_PRECEDENCE);
      }
    }
    if (errors.length === 0 && Object.keys(changes).length === 0) {
      errors.push("Provide a value, a curve, a range, a variation or a precedence.");
    }
    if (errors.length > 0) {
      return errorResponse(400, "Bad Request", errors);
    }

    const updated = await automationService.updateOutputActionAsync(outputActionId, changes);
    if (updated == null) {
      return notFound();
    }
    return {
      statusCode: 200,
      content: { data: toOutputActionResponse(updated) },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return errorResponse(503, "Service Unavailable", [(error as Error).message]);
  }
}

/**
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function deleteAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  let automationResponse: SuccessResponse<string> | ErrorResponse;

  if (
    (request.params["outputActionId"] as string) == null ||
    isNaN(parseInt(request.params["outputActionId"] as string))
  ) {
    automationResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: ["Invalid or missing output action Id."],
      },
      ...response.locals["defaultProperties"],
    };
    return automationResponse;
  }

  try {
    const outputActionId = parseInt((request.params["outputActionId"] as string) ?? "");
    const action = (
      await sprootDB.automations.actions.output.getOutputActionAsync(outputActionId)
    )[0];
    if (action == null) {
      automationResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [
            `OutputAction with Id ${request.params["outputActionId"] as string} not found.`,
          ],
        },
        ...response.locals["defaultProperties"],
      };
      return automationResponse;
    }

    await automationService.deleteOutputActionAsync(outputActionId);
    automationResponse = {
      statusCode: 200,
      content: {
        data: "Output action deleted successfully.",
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

type Level = Required<Pick<SDBOutputAction, "value" | "curve">>;

/** Reads the fixed value or the curve of a request. Null counts as absent, and `level` is null when both are. */
function parseLevel(
  body: Record<string, unknown>,
  outputKind: "pwm" | "onOff",
): { level: Level | null; errors: string[] } {
  if (body["value"] != null && body["curve"] != null) {
    return { level: null, errors: ["Provide either a value or a curve, not both."] };
  }

  if (body["curve"] != null) {
    const { curve, errors } = parseOutputCurve(body["curve"]);
    return { level: curve == null ? null : { value: null, curve }, errors };
  }

  if (body["value"] == null) {
    return { level: null, errors: [] };
  }
  const value = parseInt(String(body["value"]));
  if (isNaN(value)) {
    return { level: null, errors: ["Invalid or missing value."] };
  }
  if (value < 0 || value > 100) {
    return { level: null, errors: ["Value must be between 0 and 100."] };
  }
  const isOn = value > 0;
  return {
    level: { value: outputKind === "pwm" ? value : isOn ? 100 : 0, curve: null },
    errors: [],
  };
}

/** Solar and lunar points can only be saved once there is a location to work them out for. */
function checkLocation(level: Level | null, automationService: AutomationService): string[] {
  const needsLocation = level?.curve != null && curveEvents(level.curve).length > 0;
  return needsLocation && !automationService.timeExpressionResolver.hasCoordinates
    ? ["Solar/lunar points require system.latitude and system.longitude to be configured."]
    : [];
}

/** A curve can only follow a sensor that exists and measures what it asks for. */
function checkSensor(level: Level | null, sensorList: SensorList): string[] {
  if (level?.curve?.input !== "sensor") {
    return [];
  }
  const { sensorId, readingType } = level.curve;
  const sensor = sensorList.sensors[sensorId];
  if (sensor == null) {
    return [`Curve sensor ${sensorId} not found.`];
  }
  return sensor.units[readingType] == null
    ? [`Curve sensor ${sensorId} does not measure ${readingType}.`]
    : [];
}

/** Reads the range of a request: undefined when it is absent or invalid, null when it is to be removed. */
function parseRange(body: Record<string, unknown>): {
  range: OutputRange | null | undefined;
  errors: string[];
} {
  if (body["range"] == null) {
    return { range: body["range"] as null | undefined, errors: [] };
  }
  const { range, errors } = parseOutputRange(body["range"]);
  return { range: range ?? undefined, errors };
}

/** Reads the variation of a request: undefined when it is left out, and null when it is null. */
function parseVariation(body: Record<string, unknown>): {
  variation?: OutputVariation | null;
  errors: string[];
} {
  const value = body["variation"];
  return value == null
    ? { ...(value === null ? { variation: null } : {}), errors: [] }
    : parseOutputVariation(value);
}
