import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { SDBNotificationDestination } from "@sproot/common/database/SDBNotificationDestination";
import { INotificationDestination } from "@sproot/common/notifications/INotificationDestination";
import { maskAppriseUrl, validateAppriseUrl } from "@sproot/common/notifications/AppriseUrl";
import {
  isNotificationSeverity,
  NOTIFICATION_SEVERITY_VALUES,
  NotificationSeverity,
} from "@sproot/common/notifications/NotificationSeverity";
import { ISprootDB } from "../../../../database/ISprootDB";
import type { NotificationDestinationChanges } from "../../../../database/repositories/notifications/INotificationDestinationsRepository";
import { AppriseClient } from "../../../../notifications/AppriseClient";
import { SlidingWindowRateLimiter } from "../../../../notifications/SlidingWindowRateLimiter";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";

export const NAME_MAX_LENGTH = 64;
export const MAX_PER_HOUR_RANGE = { min: 1, max: 1000 } as const;
export const MAX_BODY_LENGTH_RANGE = { min: 32, max: 10000 } as const;
export const DEFAULT_MAX_PER_HOUR = 20;

export function toApiDestination(
  destination: SDBNotificationDestination,
): INotificationDestination {
  return {
    id: destination.id,
    name: destination.name,
    scheme: destination.scheme,
    maskedUrl: maskAppriseUrl(destination.scheme),
    minSeverity: destination.minSeverity,
    maxPerHour: destination.maxPerHour,
    maxBodyLength: destination.maxBodyLength,
    enabled: destination.enabled,
    status: destination.appriseUrl == null ? "needs_reentry" : "ok",
  };
}

export async function getAllAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  try {
    const destinations = await sprootDB.notificationDestinations.getAllAsync();
    return success(res, 200, destinations.map(toApiDestination));
  } catch (error) {
    return serviceUnavailable(req, res, "Failed to retrieve notification destinations", error);
  }
}

export async function getByIdAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  const id = parseDestinationId(req);
  if (id == null) {
    return badRequest(req, res, ["Invalid or missing notification destination Id."]);
  }
  try {
    const destination = await sprootDB.notificationDestinations.getByIdAsync(id);
    if (destination == null) {
      return notFound(req, res, id);
    }
    return success(res, 200, toApiDestination(destination));
  } catch (error) {
    return serviceUnavailable(req, res, "Failed to retrieve notification destination", error);
  }
}

export async function addAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  const body = asRecord(req.body);
  const errors: string[] = [];

  const name = validateName(body["name"], errors);
  const appriseUrl = validateAppriseUrl(body["appriseUrl"]);
  if (!appriseUrl.valid) {
    errors.push(appriseUrl.error);
  }
  const minSeverity =
    body["minSeverity"] === undefined ? "info" : validateSeverity(body["minSeverity"], errors);
  const maxPerHour =
    body["maxPerHour"] === undefined
      ? DEFAULT_MAX_PER_HOUR
      : validateMaxPerHour(body["maxPerHour"], errors);
  const maxBodyLength =
    body["maxBodyLength"] === undefined
      ? null
      : validateMaxBodyLength(body["maxBodyLength"], errors);
  const enabled = body["enabled"] === undefined ? true : validateEnabled(body["enabled"], errors);

  if (errors.length > 0 || !appriseUrl.valid) {
    return badRequest(req, res, errors);
  }

  try {
    const values = {
      name: name!,
      appriseUrl: body["appriseUrl"] as string,
      scheme: appriseUrl.scheme,
      minSeverity: minSeverity!,
      maxPerHour: maxPerHour!,
      maxBodyLength: maxBodyLength!,
      enabled: enabled!,
    };
    const id = await sprootDB.notificationDestinations.addAsync(values);
    return success(res, 201, toApiDestination({ id, ...values }));
  } catch (error) {
    return serviceUnavailable(req, res, "Failed to add notification destination", error);
  }
}

export async function updateAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  const id = parseDestinationId(req);
  if (id == null) {
    return badRequest(req, res, ["Invalid or missing notification destination Id."]);
  }

  const body = asRecord(req.body);
  const errors: string[] = [];
  const changes: NotificationDestinationChanges = {};
  if (body["name"] !== undefined) {
    const name = validateName(body["name"], errors);
    if (name !== undefined) changes.name = name;
  }
  if (body["appriseUrl"] !== undefined) {
    const appriseUrl = validateAppriseUrl(body["appriseUrl"]);
    if (appriseUrl.valid) {
      changes.appriseUrl = body["appriseUrl"] as string;
      changes.scheme = appriseUrl.scheme;
    } else {
      errors.push(appriseUrl.error);
    }
  }
  if (body["minSeverity"] !== undefined) {
    const minSeverity = validateSeverity(body["minSeverity"], errors);
    if (minSeverity !== undefined) changes.minSeverity = minSeverity;
  }
  if (body["maxPerHour"] !== undefined) {
    const maxPerHour = validateMaxPerHour(body["maxPerHour"], errors);
    if (maxPerHour !== undefined) changes.maxPerHour = maxPerHour;
  }
  if (body["maxBodyLength"] !== undefined) {
    const maxBodyLength = validateMaxBodyLength(body["maxBodyLength"], errors);
    if (maxBodyLength !== undefined) changes.maxBodyLength = maxBodyLength;
  }
  if (body["enabled"] !== undefined) {
    const enabled = validateEnabled(body["enabled"], errors);
    if (enabled !== undefined) changes.enabled = enabled;
  }

  try {
    const existing = await sprootDB.notificationDestinations.getByIdAsync(id);
    if (existing == null) {
      return notFound(req, res, id);
    }
    if (errors.length > 0) {
      return badRequest(req, res, errors);
    }

    await sprootDB.notificationDestinations.updateAsync(id, changes);
    const { appriseUrl, ...otherChanges } = changes;
    return success(
      res,
      200,
      toApiDestination({
        ...existing,
        ...otherChanges,
        appriseUrl: appriseUrl ?? existing.appriseUrl,
      }),
    );
  } catch (error) {
    return serviceUnavailable(req, res, "Failed to update notification destination", error);
  }
}

export async function deleteAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  const id = parseDestinationId(req);
  if (id == null) {
    return badRequest(req, res, ["Invalid or missing notification destination Id."]);
  }
  try {
    const deleted = await sprootDB.notificationDestinations.deleteAsync(id);
    if (deleted === 0) {
      return notFound(req, res, id);
    }
    return success(res, 200, `Notification destination with Id ${id} successfully deleted.`);
  } catch (error) {
    return serviceUnavailable(req, res, "Failed to delete notification destination", error);
  }
}

/** Sends a fixed message to one destination immediately. */
export async function testAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  const appriseClient: AppriseClient | null = req.app.get(DI_KEYS.AppriseClient) ?? null;
  const limiter: SlidingWindowRateLimiter = req.app.get(DI_KEYS.NotificationTestSendLimiter);

  const id = parseDestinationId(req);
  if (id == null) {
    return badRequest(req, res, ["Invalid or missing notification destination Id."]);
  }
  if (appriseClient == null) {
    return error(req, res, 503, "Service Unavailable", [
      "Outbound notifications are disabled because APPRISE_URL is not set.",
    ]);
  }

  let destination: SDBNotificationDestination | undefined;
  try {
    destination = await sprootDB.notificationDestinations.getByIdAsync(id);
  } catch (err) {
    return serviceUnavailable(req, res, "Failed to retrieve notification destination", err);
  }
  if (destination == null) {
    return notFound(req, res, id);
  }
  if (destination.appriseUrl == null) {
    return error(req, res, 409, "Conflict", [
      "This destination's Apprise URL cannot be decrypted with the current JWT_SECRET. Re-enter it.",
    ]);
  }
  if (!limiter.tryAcquire()) {
    res.setHeader("Retry-After", String(limiter.retryAfterSeconds()));
    return error(req, res, 429, "Too Many Requests", [
      "Too many test notifications. Try again shortly.",
    ]);
  }

  const result = await appriseClient.sendAsync({
    url: destination.appriseUrl,
    title: "Sproot test notification",
    body: `This is a test notification from Sproot for "${destination.name}".`,
    type: "info",
  });
  if (!result.ok) {
    return error(req, res, 502, "Bad Gateway", [result.reason]);
  }
  return success(res, 200, { sent: true });
}

function parseDestinationId(req: Request): number | null {
  const raw = req.params["notificationDestinationId"];
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) {
    return null;
  }
  return parseInt(raw, 10);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function validateName(value: unknown, errors: string[]): string | undefined {
  if (typeof value !== "string" || value.trim() === "") {
    errors.push("Name is required.");
    return undefined;
  }
  const name = value.trim();
  if (name.length > NAME_MAX_LENGTH) {
    errors.push(`Name must be at most ${NAME_MAX_LENGTH} characters.`);
    return undefined;
  }
  return name;
}

function validateSeverity(value: unknown, errors: string[]): NotificationSeverity | undefined {
  if (!isNotificationSeverity(value)) {
    errors.push(`Minimum severity must be one of ${NOTIFICATION_SEVERITY_VALUES.join(", ")}.`);
    return undefined;
  }
  return value;
}

function validateMaxPerHour(value: unknown, errors: string[]): number | undefined {
  if (!isIntegerInRange(value, MAX_PER_HOUR_RANGE)) {
    errors.push(
      `Max per hour must be a whole number from ${MAX_PER_HOUR_RANGE.min} to ${MAX_PER_HOUR_RANGE.max}.`,
    );
    return undefined;
  }
  return value;
}

function validateMaxBodyLength(value: unknown, errors: string[]): number | null | undefined {
  if (value === null) {
    return null;
  }
  if (!isIntegerInRange(value, MAX_BODY_LENGTH_RANGE)) {
    errors.push(
      `Max body length must be null or a whole number from ${MAX_BODY_LENGTH_RANGE.min} to ${MAX_BODY_LENGTH_RANGE.max}.`,
    );
    return undefined;
  }
  return value;
}

function validateEnabled(value: unknown, errors: string[]): boolean | undefined {
  if (typeof value !== "boolean") {
    errors.push("Enabled must be true or false.");
    return undefined;
  }
  return value;
}

function isIntegerInRange(value: unknown, range: { min: number; max: number }): value is number {
  return (
    Number.isInteger(value) && (value as number) >= range.min && (value as number) <= range.max
  );
}

function success<T>(res: Response, statusCode: number, data: T): SuccessResponse<T> {
  return { statusCode, content: { data }, ...res.locals["defaultProperties"] };
}

function error(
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

function badRequest(req: Request, res: Response, details: string[]): ErrorResponse {
  return error(req, res, 400, "Bad Request", details);
}

function notFound(req: Request, res: Response, id: number): ErrorResponse {
  return error(req, res, 404, "Not Found", [`Notification destination with Id ${id} not found.`]);
}

function serviceUnavailable(
  req: Request,
  res: Response,
  message: string,
  err: unknown,
): ErrorResponse {
  return error(req, res, 503, "Service Unavailable", [`${message}: ${(err as Error).message}`]);
}
