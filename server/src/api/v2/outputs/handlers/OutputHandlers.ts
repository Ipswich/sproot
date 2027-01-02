import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { OutputList } from "../../../../outputs/list/OutputList";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import {
  Output,
  OutputConfiguration as OutputConfigurationResponse,
  OutputCreate,
  OutputUpdate,
} from "@sproot/common/api/v2/Schemas";
import { OutputConfiguration } from "../../../../outputs/OutputConfiguration";
import { Request, Response } from "express";
import { Models } from "@sproot/common/outputs/Models";
import { toDeviceZoneId } from "../../shared/toDeviceZoneId";
import { badRequest } from "../../ResponseHelpers";
import { DeviceZoneNotFoundError } from "../../../../database/repositories/device-zones/IDeviceZonesRepository";
import { SubcontrollerNotFoundError } from "../../../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { toOutputResponse } from "../toOutputResponse";

/**
 * Possible statusCodes: 200, 404
 */
export function get(
  request: Request,
  response: Response,
): SuccessResponse<Output[]> | ErrorResponse {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  let getOutputResponse: SuccessResponse<Output[]> | ErrorResponse;

  if (request.params["outputId"] !== undefined) {
    const outputId = Number(request.params["outputId"]);
    const output = outputList.outputData[outputId];
    if (output) {
      getOutputResponse = {
        statusCode: 200,
        content: {
          data: [toOutputResponse(output)],
        },
        ...response.locals["defaultProperties"],
      };
    } else {
      getOutputResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Output with ID ${outputId} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
    }
    return getOutputResponse;
  }

  getOutputResponse = {
    statusCode: 200,
    content: {
      data: Object.values(outputList.outputData).map(toOutputResponse),
    },
    ...response.locals["defaultProperties"],
  };
  return getOutputResponse;
}

/**
 * Possible statusCodes: 201, 400, 503
 */
export async function addAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<OutputConfigurationResponse> | ErrorResponse> {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  let addOutputResponse: SuccessResponse<OutputConfigurationResponse> | ErrorResponse;

  const body: OutputCreate = request.body;
  const newOutput: Omit<OutputConfiguration, "id"> = {
    model: body.model,
    subcontrollerId: body.model === Models.ESP32_PCA9685 ? (body.subcontrollerId ?? null) : null,
    address: body.address,
    name: body.name,
    pin: body.pin,
    deviceZoneId: toDeviceZoneId(body.deviceZoneId),
    parentOutputId: null,
    isPwm: body.isPwm,
    isInvertedPwm: body.isInvertedPwm,
    color: body.color,
    automationTimeout: body.automationTimeout,
    failsafeValue: body.failsafeValue === undefined ? 0 : body.failsafeValue,
  };

  const invalidFields: Array<string> = [];
  if (newOutput.model === Models.ESP32_PCA9685 && newOutput.subcontrollerId == null) {
    invalidFields.push("Missing required field: subcontrollerId");
  }
  if (newOutput.name.trim() === "") {
    invalidFields.push("name must not be empty");
  }
  if (newOutput.model !== Models.OUTPUT_GROUP && newOutput.address.trim() === "") {
    invalidFields.push("Missing required field: address");
  }

  if (invalidFields.length > 0) {
    addOutputResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: [...invalidFields],
      },
      ...response.locals["defaultProperties"],
    };
    return addOutputResponse;
  }

  try {
    const newOutputId = await outputList.addOutputAsync(newOutput);
    addOutputResponse = {
      statusCode: 201,
      content: {
        data: { ...newOutput, id: newOutputId },
      },
      ...response.locals["defaultProperties"],
    };
    return addOutputResponse;
  } catch (error) {
    if (error instanceof DeviceZoneNotFoundError || error instanceof SubcontrollerNotFoundError) {
      return badRequest(request, response, [error.message]);
    }
    addOutputResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: ["Failed to add output to database.", (error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
    return addOutputResponse;
  }
}
/**
 * Possible statusCodes: 200, 400, 404, 503
 */
export async function updateAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<Output> | ErrorResponse> {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  let updateOutputResponse: SuccessResponse<Output> | ErrorResponse;

  const outputId = Number(request.params["outputId"]);

  const outputData = outputList.outputData[outputId];

  if (!outputData) {
    updateOutputResponse = {
      statusCode: 404,
      error: {
        name: "Not Found",
        url: request.originalUrl,
        details: [`Output with ID ${outputId} not found.`],
      },
      ...response.locals["defaultProperties"],
    };

    return updateOutputResponse;
  }

  const body: OutputUpdate = request.body;
  const model = body.model ?? outputData.model;
  const { subcontrollerId = outputData.subcontrollerId, pin = outputData.pin } = body;
  const isHosted = model === Models.ESP32_PCA9685;
  const address = body.address ?? outputData.address;

  const invalidFields: Array<string> = [];
  if (isHosted && subcontrollerId == null) {
    invalidFields.push("Missing required field: subcontrollerId");
  }
  if (body.name?.trim() === "") {
    invalidFields.push("name must not be empty");
  }
  if (model !== Models.OUTPUT_GROUP && address.trim() === "") {
    invalidFields.push("Missing required field: address");
  }
  const parentOutputId =
    body.parentOutputId === undefined ? outputData.parentOutputId : body.parentOutputId;
  const isParentChanged = parentOutputId !== outputData.parentOutputId;
  if (parentOutputId != null && (isParentChanged || model === Models.OUTPUT_GROUP)) {
    const problem = findParentProblem(
      { id: outputId, model },
      parentOutputId,
      outputList.outputData,
    );
    if (problem) {
      invalidFields.push(problem);
    }
  }
  if (invalidFields.length > 0) {
    updateOutputResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: invalidFields,
      },
      ...response.locals["defaultProperties"],
    };
    return updateOutputResponse;
  }

  outputData.model = model;
  outputData.subcontrollerId = isHosted ? subcontrollerId : null;
  outputData.address = address;
  outputData.name = body.name ?? outputData.name;
  outputData.pin = pin;
  outputData.isPwm = body.isPwm ?? outputData.isPwm;
  outputData.isInvertedPwm = body.isInvertedPwm ?? outputData.isInvertedPwm;
  outputData.color = body.color ?? outputData.color;
  outputData.automationTimeout = body.automationTimeout ?? outputData.automationTimeout;
  outputData.failsafeValue =
    body.failsafeValue === undefined ? outputData.failsafeValue : body.failsafeValue;
  outputData.deviceZoneId =
    body.deviceZoneId === undefined ? outputData.deviceZoneId : toDeviceZoneId(body.deviceZoneId);
  outputData.parentOutputId = parentOutputId;

  try {
    await outputList.updateOutputAsync(outputData as OutputConfiguration);
  } catch (error) {
    if (error instanceof DeviceZoneNotFoundError || error instanceof SubcontrollerNotFoundError) {
      return badRequest(request, response, [error.message]);
    }
    updateOutputResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: ["Failed to update output in database.", (error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
    return updateOutputResponse;
  }

  updateOutputResponse = {
    statusCode: 200,
    content: {
      data: toOutputResponse(outputData),
    },
    ...response.locals["defaultProperties"],
  };
  return updateOutputResponse;
}

/** Describes why an output cannot have this parent, or returns null when it can. */
function findParentProblem(
  output: Pick<OutputConfiguration, "id" | "model">,
  parentOutputId: number,
  outputs: OutputList["outputData"],
): string | null {
  if (parentOutputId === output.id) {
    return "Output cannot be its own parent.";
  }
  if (output.model === Models.OUTPUT_GROUP) {
    return "An output group cannot be in another output group.";
  }
  const parent = outputs[parentOutputId];
  if (!parent) {
    return `Parent output with ID ${parentOutputId} not found.`;
  }
  if (parent.model !== Models.OUTPUT_GROUP) {
    return `Parent output with ID ${parentOutputId} is not an output group.`;
  }
  return null;
}

export async function deleteAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  let deleteOutputResponse: SuccessResponse<string> | ErrorResponse;

  const outputId = Number(request.params["outputId"]);
  const outputData = outputList.outputData[outputId] as OutputConfiguration;

  if (!outputData) {
    deleteOutputResponse = {
      statusCode: 404,
      error: {
        name: "Not Found",
        url: request.originalUrl,
        details: [`Output with ID ${outputId} not found.`],
      },
      ...response.locals["defaultProperties"],
    };

    return deleteOutputResponse;
  }

  try {
    await outputList.deleteOutputAsync(outputId);

    deleteOutputResponse = {
      statusCode: 200,
      content: {
        data: "Output deleted successfully.",
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    deleteOutputResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: ["Failed to delete output from database.", (error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return deleteOutputResponse;
}
