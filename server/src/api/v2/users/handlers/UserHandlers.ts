import { IUser } from "@sproot/common/authentication/IUser";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import type { AuthenticationService } from "../../../../authentication/AuthenticationService";
import type { LoginRateLimiter } from "../../../../authentication/LoginRateLimiter";
import { LastAdminError, UserService } from "../../../../authentication/UserService";
import { UsernameTakenError } from "../../../../database/repositories/users/IUsersRepository";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { badRequest, error, notFound, serviceUnavailable, success } from "../../ResponseHelpers";
import { passwordError, validateNewUser, validateUserChanges } from "./UserValidation";

export async function getAllAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<IUser[]> | ErrorResponse> {
  try {
    return success(res, 200, await userService(req).getAllAsync());
  } catch (err) {
    return serviceUnavailable(req, res, "Failed to retrieve users", err);
  }
}

export async function getByIdAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<IUser> | ErrorResponse> {
  const id = parseUserId(req);
  if (id === null) {
    return badRequest(req, res, ["Invalid user Id."]);
  }
  try {
    const user = await userService(req).getByIdAsync(id);
    return user ? success(res, 200, user) : userNotFound(req, res, id);
  } catch (err) {
    return serviceUnavailable(req, res, "Failed to retrieve user", err);
  }
}

export async function addAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<IUser> | ErrorResponse> {
  const input = validateNewUser(req.body);
  if ("errors" in input) {
    return badRequest(req, res, input.errors);
  }
  try {
    return success(res, 201, await userService(req).addAsync(input.value));
  } catch (err) {
    return conflict(req, res, err) ?? serviceUnavailable(req, res, "Failed to add user", err);
  }
}

export async function updateAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<IUser> | ErrorResponse> {
  const id = parseUserId(req);
  if (id === null) {
    return badRequest(req, res, ["Invalid user Id."]);
  }
  const changes = validateUserChanges(req.body);
  if ("errors" in changes) {
    return badRequest(req, res, changes.errors);
  }
  try {
    const user = await userService(req).updateAsync(
      id,
      changes.value,
      res.locals["sessionTokenHash"],
    );
    return user ? success(res, 200, user) : userNotFound(req, res, id);
  } catch (err) {
    return conflict(req, res, err) ?? serviceUnavailable(req, res, "Failed to update user", err);
  }
}

export async function deleteAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  const id = parseUserId(req);
  if (id === null) {
    return badRequest(req, res, ["Invalid user Id."]);
  }
  try {
    const deleted = await userService(req).deleteAsync(id);
    return deleted
      ? success(res, 200, `User with Id ${id} successfully deleted.`)
      : userNotFound(req, res, id);
  } catch (err) {
    return conflict(req, res, err) ?? serviceUnavailable(req, res, "Failed to delete user", err);
  }
}

/** Changes the logged-in user's password. Wrong current passwords are limited like logins. */
export async function changeOwnPasswordAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  if (!(req.app.get(DI_KEYS.AuthenticationService) as AuthenticationService).enabled) {
    return error(req, res, 501, "Not Implemented", ["Authentication is not enabled."]);
  }
  const currentPassword: unknown = req.body?.currentPassword;
  const newPassword: unknown = req.body?.newPassword;
  const errors: string[] = [];
  if (typeof currentPassword !== "string" || !currentPassword) {
    errors.push("Missing required field: currentPassword");
  }
  const newPasswordError = passwordError(newPassword, "newPassword");
  if (newPasswordError) {
    errors.push(newPasswordError);
  }
  if (errors.length > 0) {
    return badRequest(req, res, errors);
  }

  const { id } = res.locals["user"] as IUser;
  const limiter = req.app.get(DI_KEYS.LoginRateLimiter) as LoginRateLimiter;
  const limiterKey = `user:${id}`;
  const retryAfterSeconds = limiter.tryAcquire(limiterKey);
  if (retryAfterSeconds > 0) {
    res.setHeader("Retry-After", String(retryAfterSeconds));
    return error(req, res, 429, "Too Many Requests", ["Too many attempts. Try again later."]);
  }
  try {
    const changed = await userService(req).changeOwnPasswordAsync(
      id,
      currentPassword as string,
      newPassword as string,
      res.locals["sessionTokenHash"],
    );
    if (!changed) {
      return badRequest(req, res, ["The current password is wrong."]);
    }
    limiter.reset(limiterKey);
    return success(res, 200, "Password changed.");
  } catch (err) {
    return serviceUnavailable(req, res, "Failed to change password", err);
  }
}

function conflict(req: Request, res: Response, err: unknown): ErrorResponse | null {
  return err instanceof UsernameTakenError || err instanceof LastAdminError
    ? error(req, res, 409, "Conflict", [err.message])
    : null;
}

function userNotFound(req: Request, res: Response, id: number): ErrorResponse {
  return notFound(req, res, `User with Id ${id} not found.`);
}

function parseUserId(req: Request): number | null {
  const id = Number(req.params["userId"]);
  return Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? id : null;
}

function userService(req: Request): UserService {
  return req.app.get(DI_KEYS.UserService) as UserService;
}
