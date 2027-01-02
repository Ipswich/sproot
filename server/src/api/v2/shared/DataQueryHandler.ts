import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { DI_KEYS } from "../../../utils/DependencyInjectionConstants";
import {
  SprootDB,
  InvalidCursorError,
  InvalidDownsampleError,
  MultipleReadingTypesError,
} from "../../../database/SprootDB";
import { safeErrorMessage, GENERIC_ERROR_MESSAGE } from "../../../utils/errorSanitizer";
import {
  OutputDataQuery,
  OutputDataQueryResponse,
  SensorDataQuery,
  SensorDataQueryResponse,
} from "@sproot/common/api/v2/Schemas";
import { DataQueryRequestBase, HistoryPage } from "../../../history/QueryTypes";
import { readQuery } from "./readQuery";

type DataQuery = SensorDataQuery | OutputDataQuery;
type DataQueryResponse = SensorDataQueryResponse | OutputDataQueryResponse;

type DataRequest<Query extends DataQuery> = Omit<Query, "timeRange.start" | "timeRange.end"> & {
  id: number;
  timeRange: DataQueryRequestBase["timeRange"];
};

export interface DataQueryDevice<Query extends DataQuery> {
  /** Device name used in the not-found message, such as "Output". */
  label: string;
  existsAsync: (db: SprootDB, id: number) => Promise<boolean>;
  getDataAsync: (db: SprootDB, request: DataRequest<Query>) => Promise<HistoryPage>;
  /** Describes what is wrong with the options that only this device has. */
  findErrors?: (request: DataRequest<Query>) => string[];
}

/** Builds a handler that returns 404 when the device does not exist. */
export function createDataQueryHandler<Query extends DataQuery>(device: DataQueryDevice<Query>) {
  return async (
    request: Request,
    response: Response,
  ): Promise<SuccessResponse<DataQueryResponse["data"]> | ErrorResponse> => {
    const sprootDB = request.app.get(DI_KEYS.SprootDB) as SprootDB;
    const query = toDataRequest(readQuery<Query>(request), Number(request.params["id"]));

    const errors = [...findErrors(query), ...(device.findErrors?.(query) ?? [])];
    if (errors.length > 0) {
      return {
        statusCode: 400,
        error: {
          name: "Validation Error",
          url: request.originalUrl,
          details: errors,
        },
        ...response.locals["defaultProperties"],
      };
    }

    try {
      if (!(await device.existsAsync(sprootDB, query.id))) {
        return {
          statusCode: 404,
          error: {
            name: "Not Found",
            url: request.originalUrl,
            details: [`${device.label} with ID ${query.id} not found.`],
          },
          ...response.locals["defaultProperties"],
        };
      }

      const result = await device.getDataAsync(sprootDB, query);
      return {
        statusCode: 200,
        content: toDataQueryResponse(result),
        ...response.locals["defaultProperties"],
      };
    } catch (error: unknown) {
      if (
        error instanceof InvalidCursorError ||
        error instanceof InvalidDownsampleError ||
        error instanceof MultipleReadingTypesError
      ) {
        return {
          statusCode: 400,
          error: {
            name: "Validation Error",
            url: request.originalUrl,
            details: [error.message],
          },
          ...response.locals["defaultProperties"],
        };
      }
      const message = safeErrorMessage(error);
      return {
        statusCode: 500,
        error: {
          name: GENERIC_ERROR_MESSAGE,
          url: request.originalUrl,
          details: [message],
        },
        ...response.locals["defaultProperties"],
      };
    }
  };
}

/** Relies on the spec refusing other query parameters, since it keeps all of them. */
function toDataRequest<Query extends DataQuery>(query: Query, id: number): DataRequest<Query> {
  const { "timeRange.start": start, "timeRange.end": end, ...options } = query;
  return { ...options, id, timeRange: { start, end } };
}

function toDataQueryResponse({ xAxis, data, nextCursor }: HistoryPage): DataQueryResponse {
  return {
    xAxis: { field: xAxis.field, values: xAxis.values },
    data: data && {
      id: data.id,
      name: data.name,
      units: data.units,
      statistics: data.statistics,
    },
    ...(nextCursor !== undefined && { nextCursor }),
  };
}

function findErrors({
  timeRange,
  cursor,
}: {
  timeRange: DataQueryRequestBase["timeRange"];
  cursor?: string | undefined;
}): string[] {
  const errors: string[] = [];
  const start = new Date(timeRange.start);
  const end = new Date(timeRange.end);
  if (!isUsableDate(start)) {
    errors.push("timeRange.start is not a valid ISO 8601 date");
  }
  if (!isUsableDate(end)) {
    errors.push("timeRange.end is not a valid ISO 8601 date");
  }
  if (end <= start) {
    errors.push("timeRange.end must be after timeRange.start");
  }
  if (cursor !== undefined && !isUsableDate(new Date(Buffer.from(cursor, "base64").toString()))) {
    errors.push("cursor contains an invalid timestamp");
  }
  return errors;
}

/** Whether the date is real and has a year of four digits, which PostgreSQL can always store. */
function isUsableDate(date: Date): boolean {
  const year = date.getUTCFullYear();
  return year >= 0 && year <= 9999;
}
