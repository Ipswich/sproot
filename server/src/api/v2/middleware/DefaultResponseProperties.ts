import { Request, Response, NextFunction } from "express";
import { isSpanContextValid, trace } from "@opentelemetry/api";
import type { ApiResponseBase } from "@sproot/common/api/v2/Responses";

export const REQUEST_ID_HEADER = "X-Request-Id";

/** The part of the response envelope that is the same for every handler. */
export type DefaultResponseProperties = Omit<ApiResponseBase, "statusCode">;

/** Stores the default response properties for handlers, and sends the request ID as a header too. */
function addDefaultProperties(_req: Request, res: Response, next: NextFunction) {
  const defaultProperties = createDefaultProperties();
  res.locals["defaultProperties"] = defaultProperties;
  res.setHeader(REQUEST_ID_HEADER, defaultProperties.requestId);
  next();
}

export function createDefaultProperties(): DefaultResponseProperties {
  return {
    timestamp: new Date().toISOString(),
    requestId: getRequestId(),
  };
}

/** The active trace ID, so a request can be looked up in tracing, or a random UUID when it is not traced. */
export function getRequestId(): string {
  const spanContext = trace.getActiveSpan()?.spanContext();
  return spanContext && isSpanContextValid(spanContext) ? spanContext.traceId : crypto.randomUUID();
}

export default addDefaultProperties;
