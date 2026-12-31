import {
  AuthenticationSession,
  AuthenticationToken,
  LoginResult,
  LogoutResult,
} from "@sproot/common/api/v2/Schemas";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import winston from "winston";
import type {
  AuthenticationService,
  NewSession,
} from "../../../../authentication/AuthenticationService";
import type { LoginRateLimiter } from "../../../../authentication/LoginRateLimiter";
import { recordLoginAttempt } from "../../../../telemetry/Metrics";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { badRequest, error, success, tooManyRequests } from "../../ResponseHelpers";
import { toUserResponse } from "../../users/toUserResponse";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "../SessionToken";

/** Logs in for a browser: the token is only in the cookie, out of reach of scripts on the page. */
export async function loginAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<LoginResult> | ErrorResponse> {
  const result = await startSessionAsync(request, response);
  if ("error" in result) {
    return result;
  }
  setSessionCookie(request, response, result.token, result.expiresAt);
  return success(response, 200, { user: toUserResponse(result.user) });
}

/** Logs in for a script: the token is in the response, to send as a bearer token. */
export async function createTokenAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<AuthenticationToken> | ErrorResponse> {
  const result = await startSessionAsync(request, response);
  if ("error" in result) {
    return result;
  }
  return success(response, 200, {
    token: result.token,
    expiresAt: result.expiresAt.toISOString(),
  });
}

/** Ends the request's session, if it has one. */
export async function logoutAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<LogoutResult> | ErrorResponse> {
  const sessionToken = readSessionToken(request);
  if (sessionToken) {
    try {
      await authenticationService(request).logoutAsync(sessionToken.token);
    } catch (err) {
      return databaseUnavailable(request, response, err);
    }
  }
  clearSessionCookie(request, response);
  return success(response, 200, { loggedOut: true });
}

/** Whether authentication is on and who is logged in. Answers 200 to anyone. */
export async function getSessionAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<AuthenticationSession> | ErrorResponse> {
  const service = authenticationService(request);
  const sessionToken = readSessionToken(request);
  if (!service.enabled) {
    return success(response, 200, {
      authenticationEnabled: false,
      user: null,
      passwordOnly: false,
    });
  }
  try {
    const session = sessionToken && (await service.getSessionAsync(sessionToken.token));
    return success(response, 200, {
      authenticationEnabled: true,
      user: session ? toUserResponse(session.user) : null,
      passwordOnly: !session && (await service.getOnlyUsernameAsync()) !== null,
    });
  } catch (err) {
    return databaseUnavailable(request, response, err);
  }
}

async function startSessionAsync(
  request: Request,
  response: Response,
): Promise<NewSession | ErrorResponse> {
  const service = authenticationService(request);
  if (!service.enabled) {
    return error(request, response, 501, "Not Implemented", ["Authentication is not enabled."]);
  }

  const password: unknown = request.body?.password;
  let username: unknown = request.body?.username;
  const passwordOnly = username === undefined;
  if (passwordOnly) {
    try {
      username = await service.getOnlyUsernameAsync();
    } catch (err) {
      return databaseUnavailable(request, response, err);
    }
  }
  const details = [];
  if (typeof username !== "string" || !username) {
    details.push("Missing username");
  }
  if (typeof password !== "string" || !password) {
    details.push("Missing password");
  }
  if (details.length > 0) {
    return badRequest(request, response, details);
  }

  const address = request.ip ?? "unknown";
  const limiter = request.app.get(DI_KEYS.LoginRateLimiter) as LoginRateLimiter;
  const retryAfterSeconds = limiter.tryAcquire(address, username as string);
  if (retryAfterSeconds > 0) {
    recordLoginAttempt("rate_limited");
    return tooManyRequests(request, response, "Too many login attempts.", retryAfterSeconds);
  }

  let session: NewSession | null;
  try {
    session = await service.loginAsync(username as string, password as string);
  } catch (err) {
    return databaseUnavailable(request, response, err);
  }
  if (!session) {
    recordLoginAttempt("failure");
    logger(request).warn("Failed login attempt", {
      "client.address": address,
      "sproot.account.action": "login_failed",
    });
    return error(request, response, 401, "Unauthorized", [
      passwordOnly ? "Invalid password." : "Invalid username or password.",
    ]);
  }
  limiter.clear(address, username as string);
  recordLoginAttempt("success");
  logger(request).info(`${session.user.username} logged in`, {
    "client.address": address,
    "sproot.account.action": "login",
  });
  return session;
}

/** Logs the cause but leaves it out of the reply, which goes to someone who may not be logged in. */
function databaseUnavailable(request: Request, response: Response, err: unknown): ErrorResponse {
  logger(request).error("Authentication could not reach the database", { err });
  return error(request, response, 503, "Service Unavailable", ["Database error."]);
}

function authenticationService(request: Request): AuthenticationService {
  return request.app.get(DI_KEYS.AuthenticationService) as AuthenticationService;
}

function logger(request: Request): winston.Logger {
  return request.app.get(DI_KEYS.Logger) as winston.Logger;
}
