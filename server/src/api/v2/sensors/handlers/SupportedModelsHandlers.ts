import { SuccessResponse } from "@sproot/common/api/v2/Responses";
import { ModelList } from "@sproot/common/sensors/Models";
import { Response } from "express";

export function supportedModelsHandler(response: Response): SuccessResponse<typeof ModelList> {
  return {
    statusCode: 200,
    content: {
      data: ModelList,
    },
    ...response.locals["defaultProperties"],
  };
}
