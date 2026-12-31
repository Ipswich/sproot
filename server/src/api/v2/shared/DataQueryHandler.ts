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
import { ValidationResultType } from "@sproot/common/api/v2/QueryTypes";

type ValidatorFn = (
  params: Record<string, unknown>,
  query: Record<string, unknown>,
) => ValidationResultType;

type QueryFn<T, R> = (db: SprootDB, params: T) => Promise<R>;

export interface DataQueryDevice {
  /** Device name used in the not-found message, such as "Output". */
  label: string;
  existsAsync: (db: SprootDB, id: number) => Promise<boolean>;
}

/** Builds a handler that validates the request and returns 404 when the device does not exist. */
export function createDataQueryHandler<
  T extends { id: number },
  R extends { data: unknown; nextCursor?: string },
>(validate: ValidatorFn, device: DataQueryDevice, queryMethod: QueryFn<T, R>) {
  return async (request: Request, response: Response): Promise<SuccessResponse | ErrorResponse> => {
    const sprootDB = request.app.get(DI_KEYS.SprootDB) as SprootDB;

    const query = (request.query ?? {}) as Record<string, unknown>;
    const params = (request.params ?? {}) as Record<string, unknown>;
    const validation = validate(params, query);
    if (!validation.valid) {
      return {
        statusCode: 400,
        error: {
          name: "Validation Error",
          url: request.originalUrl,
          details: validation.errors,
        },
        ...response.locals["defaultProperties"],
      };
    }

    const requestParams = validation.data as T;

    try {
      if (!(await device.existsAsync(sprootDB, requestParams.id))) {
        return {
          statusCode: 404,
          error: {
            name: "Not Found",
            url: request.originalUrl,
            details: [`${device.label} with ID ${requestParams.id} not found.`],
          },
          ...response.locals["defaultProperties"],
        };
      }

      const result = await queryMethod(sprootDB, requestParams);
      const responseData: Record<string, unknown> = {
        data: result.data,
      };
      if (result["nextCursor"]) {
        responseData["nextCursor"] = result["nextCursor"];
      }
      if ((result as Record<string, unknown>)["xAxis"]) {
        (responseData as Record<string, unknown>)["xAxis"] = (result as Record<string, unknown>)[
          "xAxis"
        ];
      }
      return {
        statusCode: 200,
        content: responseData,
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
