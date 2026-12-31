import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { OutputList } from "../../../../outputs/list/OutputList";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Output, OutputConfiguration } from "@sproot/common/api/v2/Schemas";
import { SDBOutput } from "@sproot/common/database/SDBOutput";
import { Request, Response } from "express";
import { Models } from "@sproot/common/outputs/Models";
import { parseDeviceZoneId } from "../../shared/parseDeviceZoneId";
import { toOutputResponse } from "../toOutputResponse";

const INVALID_FAILSAFE_VALUE = "Invalid failsafeValue: must be null or an integer from 0 to 100";

function isFailsafeValue(value: unknown): value is number | null {
  return (
    value === null ||
    (Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 100)
  );
}

/**
 * Possible statusCodes: 200, 404
 */
export function get(
  request: Request,
  response: Response,
): SuccessResponse<Output[]> | ErrorResponse {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  let getOutputResponse: SuccessResponse<Output[]> | ErrorResponse;

  if ((request.params["outputId"] as string) !== undefined) {
    const output = outputList.outputData[request.params["outputId"] as string];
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
          details: [`Output with ID ${request.params["outputId"] as string} not found.`],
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
): Promise<SuccessResponse<OutputConfiguration> | ErrorResponse> {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  let addOutputResponse: SuccessResponse<OutputConfiguration> | ErrorResponse;

  const deviceZoneId = parseDeviceZoneId(request.body["deviceZoneId"]);
  const newOutput: Omit<SDBOutput, "id"> = {
    model: request.body["model"],
    subcontrollerId:
      request.body["model"] === Models.ESP32_PCA9685
        ? (request.body["subcontrollerId"] ?? null)
        : null,
    address: request.body["address"],
    name: request.body["name"],
    pin: request.body["pin"],
    deviceZoneId: deviceZoneId.valid ? deviceZoneId.value : null,
    parentOutputId: null,
    isPwm: request.body["isPwm"],
    isInvertedPwm: request.body["isInvertedPwm"],
    color: request.body["color"],
    automationTimeout: request.body["automationTimeout"],
    failsafeValue: request.body["failsafeValue"] === undefined ? 0 : request.body["failsafeValue"],
  };

  const missingFields: Array<string> = [];
  if (newOutput.model == undefined || newOutput.model == null) {
    missingFields.push("Missing required field: model");
  }
  if (
    typeof newOutput.address !== "string" ||
    (newOutput.model !== Models.OUTPUT_GROUP && newOutput.address.trim() === "")
  ) {
    missingFields.push("Missing required field: address");
  }
  if (newOutput.name == undefined || newOutput.name == null) {
    missingFields.push("Missing required field: name");
  }
  if (newOutput.pin == undefined || newOutput.pin == null) {
    missingFields.push("Missing required field: pin");
  }
  if (newOutput.isPwm == undefined || newOutput.isPwm == null) {
    missingFields.push("Missing required field: isPwm");
  }
  if (newOutput.isInvertedPwm == undefined || newOutput.isInvertedPwm == null) {
    missingFields.push("Missing required field: isInvertedPwm");
  }
  if (newOutput.automationTimeout == undefined || newOutput.automationTimeout == null) {
    missingFields.push("Missing required field: automationTimeout");
  }
  if (!deviceZoneId.valid) {
    missingFields.push(`Invalid deviceZoneId: ${String(request.body["deviceZoneId"])}`);
  }
  if (!isFailsafeValue(newOutput.failsafeValue)) {
    missingFields.push(INVALID_FAILSAFE_VALUE);
  }

  if (missingFields.length > 0) {
    addOutputResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: [...missingFields],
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

  const outputId = parseInt((request.params["outputId"] as string) ?? "");
  if (isNaN(outputId)) {
    updateOutputResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: ["Invalid or missing output ID."],
      },
      ...response.locals["defaultProperties"],
    };

    return updateOutputResponse;
  }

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

  const model = request.body["model"] ?? outputData.model;
  const { subcontrollerId = outputData.subcontrollerId, pin = outputData.pin } = request.body;
  const isHosted = model === Models.ESP32_PCA9685;
  const address = request.body["address"] ?? outputData.address;
  const deviceZoneId =
    request.body["deviceZoneId"] === undefined
      ? { valid: true as const, value: outputData.deviceZoneId }
      : parseDeviceZoneId(request.body["deviceZoneId"]);

  const invalidFields: Array<string> = [];
  if (model !== outputData.model && !Object.keys(Models).includes(model)) {
    invalidFields.push(
      `Invalid model: ${model}. Supported models are: ${Object.keys(Models).join(", ")}`,
    );
  }
  if (isHosted && subcontrollerId == null) {
    invalidFields.push("Missing required field: subcontrollerId");
  }
  if (pin == null) {
    invalidFields.push("Missing required field: pin");
  }
  if (typeof address !== "string" || (model !== Models.OUTPUT_GROUP && address.trim() === "")) {
    invalidFields.push("Missing required field: address");
  }
  if (!deviceZoneId.valid) {
    invalidFields.push(`Invalid deviceZoneId: ${String(request.body["deviceZoneId"])}`);
  }
  const failsafeValue =
    request.body["failsafeValue"] === undefined
      ? outputData.failsafeValue
      : request.body["failsafeValue"];
  if (!isFailsafeValue(failsafeValue)) {
    invalidFields.push(INVALID_FAILSAFE_VALUE);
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
  outputData.name = request.body["name"] ?? outputData.name;
  outputData.pin = pin;
  outputData.isPwm = request.body["isPwm"] ?? outputData.isPwm;
  outputData.isInvertedPwm = request.body["isInvertedPwm"] ?? outputData.isInvertedPwm;
  outputData.color = request.body["color"] ?? outputData.color;
  outputData.automationTimeout = request.body["automationTimeout"] ?? outputData.automationTimeout;
  outputData.failsafeValue = failsafeValue;
  outputData.deviceZoneId = deviceZoneId.valid ? deviceZoneId.value : null;
  outputData.parentOutputId =
    request.body["parentOutputId"] === null
      ? null
      : (request.body["parentOutputId"] ?? outputData.parentOutputId);

  try {
    await outputList.updateOutputAsync(outputData as SDBOutput);
  } catch (error) {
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

export async function deleteAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  let deleteOutputResponse: SuccessResponse<string> | ErrorResponse;

  const outputId = parseInt((request.params["outputId"] as string) ?? "");
  if (isNaN(outputId)) {
    deleteOutputResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: ["Invalid or missing output ID."],
      },
      ...response.locals["defaultProperties"],
    };

    return deleteOutputResponse;
  }

  const outputData = outputList.outputData[outputId] as SDBOutput;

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
