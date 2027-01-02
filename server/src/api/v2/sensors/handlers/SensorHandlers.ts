import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import {
  Sensor,
  SensorConfiguration,
  SensorCreate,
  SensorUpdate,
} from "@sproot/common/api/v2/Schemas";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { Models } from "@sproot/common/sensors/Models";
import { SensorList } from "../../../../sensors/list/SensorList";
import { toDeviceZoneId } from "../../shared/toDeviceZoneId";
import { badRequest } from "../../ResponseHelpers";
import { DeviceZoneNotFoundError } from "../../../../database/repositories/device-zones/IDeviceZonesRepository";
import { SubcontrollerNotFoundError } from "../../../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { toSensorResponse } from "../toSensorResponse";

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
 */
export function get(
  request: Request,
  response: Response,
): SuccessResponse<Sensor[]> | ErrorResponse {
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  let getSensorResponse: SuccessResponse<Sensor[]> | ErrorResponse;

  if (request.params["sensorId"] !== undefined) {
    const sensorId = Number(request.params["sensorId"]);
    const sensor = sensorList.sensorData[sensorId];
    if (sensor) {
      getSensorResponse = {
        statusCode: 200,
        content: {
          data: [toSensorResponse(sensor)],
        },
        ...response.locals["defaultProperties"],
      };
    } else {
      getSensorResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Sensor with ID ${sensorId} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
    }
    return getSensorResponse;
  }

  getSensorResponse = {
    statusCode: 200,
    content: {
      data: Object.values(sensorList.sensorData).map(toSensorResponse),
    },
    ...response.locals["defaultProperties"],
  };

  return getSensorResponse;
}

/**
 * Possible statusCodes: 201, 400, 503
 */
export async function addAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<SensorConfiguration> | ErrorResponse> {
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  let addSensorResponse: SuccessResponse<SensorConfiguration> | ErrorResponse;

  const body: SensorCreate = request.body;
  const newSensor: Omit<SensorConfiguration, "id"> = {
    name: body.name,
    model: body.model,
    subcontrollerId: isHostedModel(body.model) ? (body.subcontrollerId ?? null) : null,
    address: body.address,
    color: body.color,
    pin: isPinnedModel(body.model) ? (body.pin ?? null) : null,
    deviceZoneId: toDeviceZoneId(body.deviceZoneId),
    lowCalibrationPoint: null,
    highCalibrationPoint: null,
  };

  const invalidFields: Array<string> = [];
  if (isHostedModel(newSensor.model) && newSensor.subcontrollerId == null) {
    invalidFields.push("Missing required field: subcontrollerId");
  }
  if (isPinnedModel(newSensor.model) && newSensor.pin == null) {
    invalidFields.push("Missing required field: pin");
  }
  if (newSensor.name.trim() === "") {
    invalidFields.push("name must not be empty");
  }
  if (newSensor.address.trim() === "") {
    invalidFields.push("Missing required field: address");
  }

  if (invalidFields.length > 0) {
    addSensorResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: [...invalidFields],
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
    if (error instanceof DeviceZoneNotFoundError || error instanceof SubcontrollerNotFoundError) {
      return badRequest(request, response, [error.message]);
    }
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
 **/
export async function updateAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<Sensor> | ErrorResponse> {
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  let updateSensorResponse: SuccessResponse<Sensor> | ErrorResponse;

  const sensorId = Number(request.params["sensorId"]);

  const sensorData = sensorList.sensorData[sensorId];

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

  const body: SensorUpdate = request.body;
  const model = body.model ?? sensorData.model;
  const {
    subcontrollerId = sensorData.subcontrollerId,
    pin = sensorData.pin,
    lowCalibrationPoint = sensorData.lowCalibrationPoint,
    highCalibrationPoint = sensorData.highCalibrationPoint,
  } = body;
  const address = body.address ?? sensorData.address;

  const invalidFields: Array<string> = [];
  if (isHostedModel(model) && subcontrollerId == null) {
    invalidFields.push("Missing required field: subcontrollerId");
  }
  if (isPinnedModel(model) && pin == null) {
    invalidFields.push("Missing required field: pin");
  }
  if (body.name?.trim() === "") {
    invalidFields.push("name must not be empty");
  }
  if (!address?.trim()) {
    invalidFields.push("Missing required field: address");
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

  sensorData.name = body.name ?? sensorData.name;
  sensorData.model = model;
  sensorData.subcontrollerId = isHostedModel(model) ? subcontrollerId : null;
  sensorData.address = address;
  sensorData.color = body.color ?? sensorData.color;
  sensorData.pin = isPinnedModel(model) ? pin : null;
  sensorData.lowCalibrationPoint = lowCalibrationPoint;
  sensorData.highCalibrationPoint = highCalibrationPoint;
  sensorData.deviceZoneId =
    body.deviceZoneId === undefined ? sensorData.deviceZoneId : toDeviceZoneId(body.deviceZoneId);

  try {
    await sensorList.updateSensorAsync(sensorData);
  } catch (error) {
    if (error instanceof DeviceZoneNotFoundError || error instanceof SubcontrollerNotFoundError) {
      return badRequest(request, response, [error.message]);
    }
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
      data: toSensorResponse(sensorData),
    },
    ...response.locals["defaultProperties"],
  };
  return updateSensorResponse;
}

/**
 * Possible statusCodes: 200, 400, 404, 503
 */
export async function deleteAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  let deleteSensorResponse: SuccessResponse<string> | ErrorResponse;

  const sensorId = Number(request.params["sensorId"]);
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
