import { NextFunction, Request, Response } from "express";
import winston from "winston";
import { AuthenticationService, hashToken } from "../../../authentication/AuthenticationService";
import { DI_KEYS } from "../../../utils/DependencyInjectionConstants";
import { readSessionToken, setSessionCookie } from "../authentication/SessionToken";
import { error } from "../ResponseHelpers";

export const REQUEST_HEADER = "X-Sproot-Request";
/** Methods that only read, so they need neither the request header nor a role that can write. */
export const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];

/**
 * Rejects requests without an active session while authentication is on, and puts the session's
 * user in `response.locals.user`, with the token's hash in `response.locals.sessionTokenHash`.
 *
 * Changes made with the cookie also need the `X-Sproot-Request` header. Another origin can only
 * send a custom header after a CORS preflight, which this API never grants with credentials.
 */
export async function authenticateMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const service = request.app.get(DI_KEYS.AuthenticationService) as AuthenticationService;
  if (!service.enabled) {
    next();
    return;
  }

  const sessionToken = readSessionToken(request);
  if (!sessionToken) {
    reject(request, response, 401, "Unauthorized", "Not logged in.");
    return;
  }

  const { token, source } = sessionToken;
  try {
    const session = await service.getSessionAsync(token);
    if (!session) {
      reject(request, response, 401, "Unauthorized", "Session is invalid or has expired.");
      return;
    }
    if (source === "cookie") {
      if (!SAFE_METHODS.includes(request.method) && !request.get(REQUEST_HEADER)) {
        reject(request, response, 403, "Forbidden", `Missing ${REQUEST_HEADER} header.`);
        return;
      }
      const extendedTo = await service.extendIfDueAsync(token, session.expiresAt);
      if (extendedTo) {
        setSessionCookie(request, response, token, extendedTo);
      }
    }
    response.locals["user"] = session.user;
    response.locals["sessionTokenHash"] = hashToken(token);
  } catch (err) {
    (request.app.get(DI_KEYS.Logger) as winston.Logger).error("Could not check a session", { err });
    reject(request, response, 503, "Service Unavailable", "Could not check the session.");
    return;
  }
  next();
}

function reject(
  request: Request,
  response: Response,
  statusCode: number,
  name: string,
  detail: string,
): void {
  response.status(statusCode).json(error(request, response, statusCode, name, [detail]));
}
