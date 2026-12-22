import { NextFunction, Request, Response } from "express";
import { hasRole, UserRole } from "@sproot/common/authentication/UserRole";
import winston from "winston";
import type { AuthenticationService } from "../../../authentication/AuthenticationService";
import { DI_KEYS } from "../../../utils/DependencyInjectionConstants";
import { readSessionToken } from "../authentication/SessionToken";

const CHECK_INTERVAL_MS = 5_000;

/**
 * Closes a long-lived response soon after its session ends or its user falls below the role.
 * When a check fails, for example because the database is down, the stream stays open until the next.
 */
export function endStreamWithSession(minimum: UserRole) {
  return function endStreamWithSessionMiddleware(
    request: Request,
    response: Response,
    next: NextFunction,
  ) {
    const service = request.app.get(DI_KEYS.AuthenticationService) as AuthenticationService;
    const sessionToken = service.enabled ? readSessionToken(request) : null;
    if (!sessionToken) {
      next();
      return;
    }

    const checkAsync = async () => {
      try {
        const session = await service.getSessionAsync(sessionToken.token);
        if (!session || !hasRole(session.user.role, minimum)) {
          response.destroy();
        }
      } catch (err) {
        const logger = request.app.get(DI_KEYS.Logger) as winston.Logger;
        logger.warn("Could not check the session of an open stream", { err });
      }
    };
    const interval = setInterval(() => void checkAsync(), CHECK_INTERVAL_MS);
    response.once("close", () => clearInterval(interval));
    next();
  };
}
