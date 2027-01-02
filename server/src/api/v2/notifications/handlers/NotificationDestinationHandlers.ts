import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import {
  NotificationDestination as NotificationDestinationResponse,
  NotificationDestinationCreate,
  NotificationDestinationUpdate,
  NotificationTestResult,
} from "@sproot/common/api/v2/Schemas";
import { NotificationDestination } from "../../../../notifications/NotificationDestination";
import { validateAppriseUrl } from "@sproot/common/notifications/AppriseUrl";
import { ISprootDB } from "../../../../database/ISprootDB";
import type { NotificationDestinationChanges } from "../../../../database/repositories/notifications/INotificationDestinationsRepository";
import { AppriseClient } from "../../../../notifications/AppriseClient";
import { SlidingWindowRateLimiter } from "../../../../notifications/SlidingWindowRateLimiter";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { badRequest, error, notFound, serviceUnavailable, success } from "../../ResponseHelpers";
import { toNotificationDestinationResponse } from "../toNotificationDestinationResponse";

const NAME_REQUIRED = "Name is required.";

/** The fields that are stored as they are sent. */
const SETTING_KEYS = [
  "minSeverity",
  "maxPerHour",
  "maxBodyLength",
  "enabled",
] as const satisfies (keyof NotificationDestinationUpdate)[];

export async function getAllAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<NotificationDestinationResponse[]> | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  try {
    const destinations = await sprootDB.notificationDestinations.getAllAsync();
    return success(res, 200, destinations.map(toNotificationDestinationResponse));
  } catch (err) {
    return serviceUnavailable(req, res, "Failed to retrieve notification destinations", err);
  }
}

export async function getByIdAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<NotificationDestinationResponse> | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  const id = Number(req.params["notificationDestinationId"]);
  try {
    const destination = await sprootDB.notificationDestinations.getByIdAsync(id);
    if (destination == null) {
      return notFound(req, res, `Notification destination with Id ${id} not found.`);
    }
    return success(res, 200, toNotificationDestinationResponse(destination));
  } catch (err) {
    return serviceUnavailable(req, res, "Failed to retrieve notification destination", err);
  }
}

export async function addAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<NotificationDestinationResponse> | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  // Request validation has filled in the defaults.
  const body: Required<NotificationDestinationCreate> = req.body;

  const name = body.name.trim();
  const appriseUrl = validateAppriseUrl(body.appriseUrl);
  if (name === "" || !appriseUrl.valid) {
    return badRequest(req, res, [
      ...(name === "" ? [NAME_REQUIRED] : []),
      ...(appriseUrl.valid ? [] : [appriseUrl.error]),
    ]);
  }

  try {
    const values = {
      name,
      appriseUrl: body.appriseUrl,
      scheme: appriseUrl.scheme,
      minSeverity: body.minSeverity,
      maxPerHour: body.maxPerHour,
      maxBodyLength: body.maxBodyLength,
      enabled: body.enabled,
    };
    const id = await sprootDB.notificationDestinations.addAsync(values);
    return success(res, 201, toNotificationDestinationResponse({ id, ...values }));
  } catch (err) {
    return serviceUnavailable(req, res, "Failed to add notification destination", err);
  }
}

export async function updateAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<NotificationDestinationResponse> | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  const id = Number(req.params["notificationDestinationId"]);

  const body: NotificationDestinationUpdate = req.body;
  const errors: string[] = [];
  const changes: NotificationDestinationChanges = Object.fromEntries(
    SETTING_KEYS.filter((key) => body[key] !== undefined).map((key) => [key, body[key]]),
  );
  if (body.name !== undefined) {
    changes.name = body.name.trim();
    if (changes.name === "") {
      errors.push(NAME_REQUIRED);
    }
  }
  if (body.appriseUrl !== undefined) {
    const appriseUrl = validateAppriseUrl(body.appriseUrl);
    if (appriseUrl.valid) {
      changes.appriseUrl = body.appriseUrl;
      changes.scheme = appriseUrl.scheme;
    } else {
      errors.push(appriseUrl.error);
    }
  }

  try {
    const existing = await sprootDB.notificationDestinations.getByIdAsync(id);
    if (existing == null) {
      return notFound(req, res, `Notification destination with Id ${id} not found.`);
    }
    if (errors.length > 0) {
      return badRequest(req, res, errors);
    }

    await sprootDB.notificationDestinations.updateAsync(id, changes);
    const { appriseUrl, ...otherChanges } = changes;
    return success(
      res,
      200,
      toNotificationDestinationResponse({
        ...existing,
        ...otherChanges,
        appriseUrl: appriseUrl ?? existing.appriseUrl,
      }),
    );
  } catch (err) {
    return serviceUnavailable(req, res, "Failed to update notification destination", err);
  }
}

export async function deleteAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  const id = Number(req.params["notificationDestinationId"]);
  try {
    const deleted = await sprootDB.notificationDestinations.deleteAsync(id);
    if (deleted === 0) {
      return notFound(req, res, `Notification destination with Id ${id} not found.`);
    }
    return success(res, 200, `Notification destination with Id ${id} successfully deleted.`);
  } catch (err) {
    return serviceUnavailable(req, res, "Failed to delete notification destination", err);
  }
}

/** Sends a fixed message to one destination immediately. */
export async function testAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<NotificationTestResult> | ErrorResponse> {
  const sprootDB: ISprootDB = req.app.get(DI_KEYS.SprootDB);
  const appriseClient: AppriseClient | null = req.app.get(DI_KEYS.AppriseClient) ?? null;
  const limiter: SlidingWindowRateLimiter = req.app.get(DI_KEYS.NotificationTestSendLimiter);

  const id = Number(req.params["notificationDestinationId"]);
  if (appriseClient == null) {
    return error(req, res, 503, "Service Unavailable", [
      "Outbound notifications are disabled because APPRISE_URL is not set.",
    ]);
  }

  let destination: NotificationDestination | undefined;
  try {
    destination = await sprootDB.notificationDestinations.getByIdAsync(id);
  } catch (err) {
    return serviceUnavailable(req, res, "Failed to retrieve notification destination", err);
  }
  if (destination == null) {
    return notFound(req, res, `Notification destination with Id ${id} not found.`);
  }
  if (destination.appriseUrl == null) {
    return error(req, res, 409, "Conflict", [
      "This destination's Apprise URL cannot be decrypted with the current ENCRYPTION_KEY. Re-enter it.",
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
