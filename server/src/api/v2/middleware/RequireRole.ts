import { NextFunction, Request, Response } from "express";
import { IUser } from "@sproot/common/authentication/IUser";
import { hasRole, UserRole } from "@sproot/common/authentication/UserRole";
import type { AuthenticationService } from "../../../authentication/AuthenticationService";
import { DI_KEYS } from "../../../utils/DependencyInjectionConstants";
import { error } from "../ResponseHelpers";
import { SAFE_METHODS } from "./Authenticate";

/** Rejects users below a role. While authentication is off, everyone is let through. */
export function requireRole(minimum: UserRole) {
  return requireRoles({ read: minimum, write: minimum });
}

/** Like `requireRole`, with separate roles for reading (GET) and for every other method. */
export function requireRoles({ read, write }: { read: UserRole; write: UserRole }) {
  return function requireRoleMiddleware(request: Request, response: Response, next: NextFunction) {
    const service = request.app.get(DI_KEYS.AuthenticationService) as AuthenticationService;
    if (!service.enabled) {
      next();
      return;
    }
    const minimum = SAFE_METHODS.includes(request.method) ? read : write;
    const user = response.locals["user"] as IUser | undefined;
    if (user && hasRole(user.role, minimum)) {
      next();
      return;
    }
    response
      .status(403)
      .json(error(request, response, 403, "Forbidden", [`This needs the ${minimum} role.`]));
  };
}
