import { NextFunction, Request, Response } from "express";
import { hasBearerToken } from "../authentication/SessionToken";
import { error } from "../ResponseHelpers";
import { REQUEST_HEADER, SAFE_METHODS } from "./Authenticate";

/**
 * Rejects changes that a browser sends without the `X-Sproot-Request` header, whether or not
 * authentication is on. Browsers add an Origin header to every change, and let a page on another
 * origin send `X-Sproot-Request` or a bearer token only after a CORS preflight, which this API never
 * grants. Clients that are not browsers send no Origin and need no header.
 */
export function rejectOtherOrigins(request: Request, response: Response, next: NextFunction): void {
  if (
    SAFE_METHODS.includes(request.method) ||
    request.get("Origin") === undefined ||
    hasBearerToken(request) ||
    request.get(REQUEST_HEADER)
  ) {
    next();
    return;
  }
  response
    .status(403)
    .json(error(request, response, 403, "Forbidden", [`Missing ${REQUEST_HEADER} header.`]));
}
