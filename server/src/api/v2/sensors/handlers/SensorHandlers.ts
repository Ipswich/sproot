import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { SDBSensor } from "@sproot/database/SDBSensor";
import { SuccessResponse, ErrorResponse } from "@sproot/api/v2/Responses";
import { Request, Response } from "express";
import { Models } from "@sproot/common/sensors/Models";
import { SensorList } from "../../../../sensors/list/SensorList";
import { parseDeviceZoneId } from "../../shared/parseDeviceZoneId";

const HOSTED_MODELS: string[] = [
  Models.ESP32_BME280,
  Models.ESP32_DS18B20,
  Models.ESP32_ADS1115,
  Models.ESP32_CAPACITIVE_MOISTURE_SENSOR,
];

const PINNED_MODELS: string[] = [
  Models.ADS1115,
  Models.CAPACITIVE_MOISTURE_SENSOR,
  Models.ESP32_ADS1115,
  Models.ESP32_CAPACITIVE_MOISTURE_SENSOR,
];

/** Whether sensors of this model are read through a subcontroller. */
function isHostedModel(model: string): boolean {
  return HOSTED_MODELS.includes(model);
}

/** Whether sensors of this model are read from one pin of a device with several. */
function isPinnedModel(model: string): boolean {
  return PINNED_MODELS.includes(model);
}

/**
 * Possible statusCodes: 200, 404
 * @param request
 * @param response
 * @returns
 */
export function get(request: Request, response: Response): SuccessResponse | ErrorResponse {
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  let getSensorResponse: SuccessResponse | ErrorResponse;

  if ((request.params["sensorId"] as string) !== undefined) {
    if (sensorList.sensorData[request.params["sensorId"] as string]) {
      getSensorResponse = {
        statusCode: 200,
        content: {
          data: [sensorList.sensorData[request.params["sensorId"] as string]],
        },
        ...response.locals["defaultProperties"],
      };
    } else {
      getSensorResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Sensor with ID ${request.params["sensorId"] as string} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
    }
    return getSensorResponse;
  }

  getSensorResponse = {
    statusCode: 200,
    content: {
      data: Object.values(sensorList.sensorData),
    },
    ...response.locals["defaultProperties"],
  };

  return getSensorResponse;
}

/**
 * Possible statusCodes: 201, 400, 503
 * @param request
 * @param response
 * @returns
 */
export async function addAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  let addSensorResponse: SuccessResponse | ErrorResponse;

  const deviceZoneId = parseDeviceZoneId(request.body["deviceZoneId"]);
  const newSensor: Omit<SDBSensor, "id"> = {
    name: request.body["name"],
    model: request.body["model"],
    subcontrollerId: request.body["subcontrollerId"],
    address: request.body["address"],
    color: request.body["color"],
    pin: request.body["pin"],
    deviceZoneId: deviceZoneId.valid ? deviceZoneId.value : null,
    lowCalibrationPoint: null,
    highCalibrationPoint: null,
  };

  const missingFields: Array<string> = [];
  if (newSensor.name == undefined || newSensor.name == null) {
    missingFields.push("Missing required field: name");
  }
  if (newSensor.model == undefined || newSensor.model == null) {
    missingFields.push("Missing required field: model");
  } else if (
    !Object.keys(Models)
      .map((key) => key)
      .includes(newSensor.model)
  ) {
    missingFields.push(
      `Invalid model: ${newSensor.model}. Supported models are: ${Object.keys(Models).join(", ")}`,
    );
  }
  if (isPinnedModel(newSensor.model)) {
    if (newSensor.pin == undefined || newSensor.pin == null) {
      missingFields.push("Missing required field: pin");
    }
  }

  if (typeof newSensor.address !== "string" || newSensor.address.trim() === "") {
    missingFields.push("Missing required field: address");
  }
  if (!deviceZoneId.valid) {
    missingFields.push(`Invalid deviceZoneId: ${String(request.body["deviceZoneId"])}`);
  }

  if (missingFields.length > 0) {
    addSensorResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: [...missingFields],
      },
      ...response.locals["defaultProperties"],
    };
    return addSensorResponse;
  }

  try {
    const newSensorId = await sensorList.addSensorAsync(newSensor);

    addSensorResponse = {
      statusCode: 201,
      content: {
        data: { ...newSensor, id: newSensorId },
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    addSensorResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: ["Failed to add sensor to database", (error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return addSensorResponse;
}

/**
 * Possible statusCodes: 200, 400, 404, 503
 * @param request
 * @param response
 * @returns
 **/
export async function updateAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  let updateSensorResponse: SuccessResponse | ErrorResponse;

  const sensorId = parseInt((request.params["sensorId"] as string) ?? "");
  if (isNaN(sensorId)) {
    updateSensorResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: ["Invalid or missing sensor ID."],
      },
      ...response.locals["defaultProperties"],
    };

    return updateSensorResponse;
  }

  const sensorData = sensorList.sensorData[sensorId] as SDBSensor;

  if (!sensorData) {
    updateSensorResponse = {
      statusCode: 404,
      error: {
        name: "Not Found",
        url: request.originalUrl,
        details: [`Sensor with ID ${sensorId} not found.`],
      },
      ...response.locals["defaultProperties"],
    };
    return updateSensorResponse;
  }

  const model = request.body["model"] ?? sensorData.model;
  const subcontrollerId =
    request.body["subcontrollerId"] === undefined
      ? sensorData.subcontrollerId
      : request.body["subcontrollerId"];
  const pin = request.body["pin"] === undefined ? sensorData.pin : request.body["pin"];
  const address = request.body["address"] ?? sensorData.address;
  const deviceZoneId =
    request.body["deviceZoneId"] === undefined
      ? { valid: true as const, value: sensorData.deviceZoneId }
      : parseDeviceZoneId(request.body["deviceZoneId"]);

  const invalidFields: Array<string> = [];
  if (model !== sensorData.model && !Object.keys(Models).includes(model)) {
    invalidFields.push(
      `Invalid model: ${model}. Supported models are: ${Object.keys(Models).join(", ")}`,
    );
  }
  if (isHostedModel(model) && subcontrollerId == null) {
    invalidFields.push("Missing required field: subcontrollerId");
  }
  if (isPinnedModel(model) && pin == null) {
    invalidFields.push("Missing required field: pin");
  }
  if (typeof address !== "string" || address.trim() === "") {
    invalidFields.push("Missing required field: address");
  }
  if (!deviceZoneId.valid) {
    invalidFields.push(`Invalid deviceZoneId: ${String(request.body["deviceZoneId"])}`);
  }
  if (invalidFields.length > 0) {
    updateSensorResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: invalidFields,
      },
      ...response.locals["defaultProperties"],
    };
    return updateSensorResponse;
  }

  sensorData.name = request.body["name"] ?? sensorData.name;
  sensorData.model = model;
  sensorData.subcontrollerId = subcontrollerId;
  sensorData.address = address;
  sensorData.color = request.body["color"] ?? sensorData.color;
  sensorData.pin = pin;
  sensorData.lowCalibrationPoint =
    request.body["lowCalibrationPoint"] ?? sensorData.lowCalibrationPoint;
  sensorData.highCalibrationPoint =
    request.body["highCalibrationPoint"] ?? sensorData.highCalibrationPoint;
  sensorData.deviceZoneId = deviceZoneId.valid ? deviceZoneId.value : null;

  try {
    await sensorList.updateSensorAsync(sensorData);
  } catch (error) {
    updateSensorResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: ["Failed to update sensor in database.", (error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
    return updateSensorResponse;
  }

  updateSensorResponse = {
    statusCode: 200,
    content: {
      data: sensorData,
    },
    ...response.locals["defaultProperties"],
  };
  return updateSensorResponse;
}

/**
 * Possible statusCodes: 200, 400, 404, 503
 * @param request
 * @param response
 * @returns
 */
export async function deleteAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  let deleteSensorResponse: SuccessResponse | ErrorResponse;

  const sensorId = parseInt((request.params["sensorId"] as string) ?? "");
  if (isNaN(sensorId)) {
    deleteSensorResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: ["Invalid or missing sensor ID."],
      },
      ...response.locals["defaultProperties"],
    };

    return deleteSensorResponse;
  }

  if (sensorList.sensorData[sensorId] === undefined) {
    deleteSensorResponse = {
      statusCode: 404,
      error: {
        name: "Not Found",
        url: request.originalUrl,
        details: [`Sensor with ID ${sensorId} not found.`],
      },
      ...response.locals["defaultProperties"],
    };
    return deleteSensorResponse;
  }

  try {
    await sensorList.deleteSensorAsync(sensorId);

    deleteSensorResponse = {
      statusCode: 200,
      content: {
        data: "Sensor deleted successfully.",
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    deleteSensorResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: ["Failed to delete sensor from database.", (error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return deleteSensorResponse;
}
