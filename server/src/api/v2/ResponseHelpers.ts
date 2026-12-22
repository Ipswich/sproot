import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";

export function success<T>(res: Response, statusCode: number, data: T): SuccessResponse<T> {
  return { statusCode, content: { data }, ...res.locals["defaultProperties"] };
}

export function error(
  req: Request,
  res: Response,
  statusCode: number,
  name: string,
  details: string[],
): ErrorResponse {
  return {
    statusCode,
    error: { name, url: req.originalUrl, details },
    ...res.locals["defaultProperties"],
  };
}

export function badRequest(req: Request, res: Response, details: string[]): ErrorResponse {
  return error(req, res, 400, "Bad Request", details);
}

export function notFound(req: Request, res: Response, detail: string): ErrorResponse {
  return error(req, res, 404, "Not Found", [detail]);
}

/** A 429 that says how long to wait, in the message and in the Retry-After header. */
export function tooManyRequests(
  req: Request,
  res: Response,
  message: string,
  retryAfterSeconds: number,
): ErrorResponse {
  res.setHeader("Retry-After", String(retryAfterSeconds));
  const minutes = Math.ceil(retryAfterSeconds / 60);
  return error(req, res, 429, "Too Many Requests", [
    `${message} Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
  ]);
}

/** A 503 for a failure reading or writing the database, with `message` before the error's own. */
export function serviceUnavailable(
  req: Request,
  res: Response,
  message: string,
  err: unknown,
): ErrorResponse {
  return error(req, res, 503, "Service Unavailable", [`${message}: ${(err as Error).message}`]);
}
