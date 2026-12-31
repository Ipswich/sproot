import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { OutputControlModeUpdate, OutputManualStateUpdate } from "@sproot/common/api/v2/Schemas";
import { ControlMode } from "@sproot/common/outputs/IOutputBase";
import { Request, Response } from "express";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { OutputList } from "../../../../outputs/list/OutputList";
import { SDBOutputState } from "@sproot/common/database/SDBOutputState";
import { toDbDate } from "../../../../utils/dateUtils";

/**
 * Possible statusCodes: 200, 400, 404, 409
 */
export async function setControlModeAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<string[]> | ErrorResponse> {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  const outputId = String(Number(request.params["outputId"]));
  const { controlMode }: OutputControlModeUpdate = request.body;
  const output = outputList.outputData[outputId];
  let controlModeResponse: SuccessResponse<string[]> | ErrorResponse;

  if (!output) {
    controlModeResponse = {
      statusCode: 404,
      error: {
        name: "Not Found",
        url: request.originalUrl,
        details: [`Output with ID ${outputId} not found.`],
      },
      ...response.locals["defaultProperties"],
    };
    return controlModeResponse;
  }

  if (output.parentOutputId != null) {
    controlModeResponse = {
      statusCode: 409,
      error: {
        name: "Conflict",
        url: request.originalUrl,
        details: [
          "Output is not a top-level output. Control mode can only be set on top-level outputs.",
        ],
      },
      ...response.locals["defaultProperties"],
    };
    return controlModeResponse;
  }

  await outputList.updateControlModeAsync(outputId, controlMode);

  controlModeResponse = {
    statusCode: 200,
    content: {
      data: ["Control mode successfully updated."],
    },
    ...response.locals["defaultProperties"],
  };
  return controlModeResponse;
}

/**
 * Possible statusCodes: 200, 400, 404, 409
 */
export async function setManualStateAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<string[]> | ErrorResponse> {
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  const outputId = String(Number(request.params["outputId"]));
  const body: OutputManualStateUpdate = request.body;
  const output = outputList.outputData[outputId];
  let manualStateResponse: SuccessResponse<string[]> | ErrorResponse;

  if (!output) {
    manualStateResponse = {
      statusCode: 404,
      error: {
        name: "Not Found",
        url: request.originalUrl,
        details: [`Output with ID ${outputId} not found.`],
      },
      ...response.locals["defaultProperties"],
    };
    return manualStateResponse;
  }

  if (output.parentOutputId) {
    manualStateResponse = {
      statusCode: 409,
      error: {
        name: "Conflict",
        url: request.originalUrl,
        details: [
          "Output is not a top-level output. Manual state can only be set on top-level outputs.",
        ],
      },
      ...response.locals["defaultProperties"],
    };
    return manualStateResponse;
  }

  await outputList.setStateAsync(outputId, {
    value: Math.trunc(body.value),
    controlMode: ControlMode.manual,
    logTime: toDbDate(),
  } as SDBOutputState);

  if (output.state.controlMode == ControlMode.manual) {
    await outputList.executeOutputStateAsync(outputId);
  }

  manualStateResponse = {
    statusCode: 200,
    content: {
      data: ["Manual state successfully updated."],
    },
    ...response.locals["defaultProperties"],
  };

  return manualStateResponse;
}
