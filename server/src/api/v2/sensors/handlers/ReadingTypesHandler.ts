import { ReadingTypes } from "@sproot/common/api/v2/Schemas";
import { SuccessResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { SensorList } from "../../../../sensors/list/SensorList";
import { ReadingType } from "@sproot/common/sensors/ReadingType";

export function readingTypesHandler(
  request: Request,
  response: Response,
): SuccessResponse<ReadingTypes> {
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  const readingTypes: ReadingTypes = {};
  Object.values(sensorList.sensors).forEach((sensor) => {
    for (const readingType in sensor.units) {
      readingTypes[readingType as ReadingType] = sensor.units[readingType as ReadingType];
    }
  });

  const getReadingTypesResponse = {
    statusCode: 200,
    content: {
      data: readingTypes,
    },
    ...response.locals["defaultProperties"],
  };
  return getReadingTypesResponse;
}
