import { Request, Response } from "express";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { SettingsService } from "../../../../settings/SettingsService";
import { ApplicationSettings, ApplicationSettingsUpdate } from "@sproot/common/api/v2/Schemas";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import {
  SettingsKey,
  SettingsSchema,
  SECRET_SETTINGS,
  SETTINGS,
} from "../../../../database/settings/SettingsSchema";
import { durationToMilliseconds } from "../../../../utils/DurationValidation";
import { RetentionService } from "../../../../retention/RetentionService";
import { toSettingsResponse } from "../toSettingsResponse";

const MAX_HEARTBEAT_URL_LENGTH = 2048;
const SECRET_MASK = "•••";
const MIN_STALE_AFTER_MS = 60_000;

function validateHeartbeatUrl(value: string, key: string): string | null {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url == null || (url.protocol !== "http:" && url.protocol !== "https:") || /\s/.test(value)) {
    return `${key} must be an http or https URL of at most ${MAX_HEARTBEAT_URL_LENGTH} characters, or null`;
  }
  if (value.includes(SECRET_MASK)) {
    return `${key} is the masked URL shown by Sproot; enter the full URL to replace it`;
  }
  return null;
}

/** A secret URL setting as its origin followed by a mask, such as `https://hc-ping.com/•••`. */
export function maskSecretUrl(value: string): string {
  return URL.canParse(value) ? `${new URL(value).origin}/${SECRET_MASK}` : SECRET_MASK;
}

function maskSecrets<T extends Record<string, unknown>>(settings: T): T {
  return Object.fromEntries(
    Object.entries(settings).map(([key, value]) => [
      key,
      SECRET_SETTINGS.has(key) && typeof value === "string" ? maskSecretUrl(value) : value,
    ]),
  ) as T;
}

function validateCoordinate(
  value: string,
  key: SettingsKey,
  min: number,
  max: number,
): string | null {
  if (value.trim() === "") {
    return `${key} cannot be empty. Use null to clear it.`;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return `${key} must be a valid number.`;
  }

  if (parsed < min || parsed > max) {
    return `${key} must be between ${min} and ${max}.`;
  }

  return null;
}

/** Checks what the API spec cannot express, and returns what is wrong. */
async function validateUpdatesAsync(
  updates: ApplicationSettingsUpdate,
  retentionService: RetentionService,
): Promise<string[]> {
  const errors: (string | null)[] = [];

  for (const key of [SETTINGS.sensors.data_retention, SETTINGS.outputs.data_retention]) {
    const duration = updates[key];
    if (duration != null && !(await retentionService.isApplicableDurationAsync(duration))) {
      errors.push(`${key}: "${duration}" is out of range for a retention policy`);
    }
  }

  const staleAfter = updates[SETTINGS.notifications.stale_after];
  if (staleAfter != null && durationToMilliseconds(staleAfter)! < MIN_STALE_AFTER_MS) {
    errors.push(`${SETTINGS.notifications.stale_after} must be at least 1 minute`);
  }

  const heartbeatUrl = updates[SETTINGS.notifications.heartbeat_url];
  if (heartbeatUrl != null) {
    errors.push(validateHeartbeatUrl(heartbeatUrl, SETTINGS.notifications.heartbeat_url));
  }

  const latitude = updates[SETTINGS.system.latitude];
  if (latitude != null) {
    errors.push(validateCoordinate(latitude, SETTINGS.system.latitude, -90, 90));
  }

  const longitude = updates[SETTINGS.system.longitude];
  if (longitude != null) {
    errors.push(validateCoordinate(longitude, SETTINGS.system.longitude, -180, 180));
  }

  return errors.filter((error) => error !== null);
}

export async function getSettingsAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<ApplicationSettings> | ErrorResponse> {
  const service = request.app.get(DI_KEYS.SettingsService) as SettingsService;

  try {
    const allSettings = (await service.getAllAsync()) as Partial<SettingsSchema>;
    return {
      statusCode: 200,
      content: {
        data: toSettingsResponse(maskSecrets(allSettings)),
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [`Failed to retrieve settings: ${(error as Error).message}`],
      },
      ...response.locals["defaultProperties"],
    };
  }
}

export async function updateSettingsAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<ApplicationSettingsUpdate> | ErrorResponse> {
  const updates: ApplicationSettingsUpdate = request.body;
  const errors = await validateUpdatesAsync(updates, request.app.get(DI_KEYS.RetentionService));

  if (errors.length > 0) {
    return {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: errors,
      },
      ...response.locals["defaultProperties"],
    };
  }

  const service = request.app.get(DI_KEYS.SettingsService) as SettingsService;

  try {
    if (Object.keys(updates).length > 0) {
      await service.updateAsync(updates);
    }
    return {
      statusCode: 200,
      content: {
        data: maskSecrets(updates),
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [`Failed to update settings: ${(error as Error).message}`],
      },
      ...response.locals["defaultProperties"],
    };
  }
}
