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
  TEMPERATURE_UNITS,
} from "../../../../database/settings/SettingsSchema";
import { durationToMilliseconds, validateDuration } from "../../../../utils/DurationValidation";
import { RetentionService } from "../../../../retention/RetentionService";
import { toSettingsResponse } from "../toSettingsResponse";

const KNOWN_KEYS = new Set<string>();
for (const section of Object.values(SETTINGS)) {
  for (const value of Object.values(section) as string[]) {
    KNOWN_KEYS.add(value);
  }
}

const RETENTION_DURATION_KEYS = new Set<SettingsKey>([
  "sensors.data_retention",
  "outputs.data_retention",
  "system.backup_retention",
  "notifications.stale_after",
  "notifications.episode_retention",
  "notifications.max_delivery_age",
]);

const DATA_RETENTION_KEYS = new Set<SettingsKey>([
  SETTINGS.sensors.data_retention,
  SETTINGS.outputs.data_retention,
]);

const BOOLEAN_KEYS = new Set<SettingsKey>([SETTINGS.system.log_debug]);

const MAX_HEARTBEAT_URL_LENGTH = 2048;
const SECRET_MASK = "•••";
const MIN_STALE_AFTER_MS = 60_000;

function validateHeartbeatUrl(value: string, key: string): string | null {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (
    url == null ||
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    /\s/.test(value) ||
    value.length > MAX_HEARTBEAT_URL_LENGTH
  ) {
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

function getActualType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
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
  const body = request.body;

  if (body === null || body === undefined || typeof body !== "object" || Array.isArray(body)) {
    return {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: ["Request body must be a JSON object"],
      },
      ...response.locals["defaultProperties"],
    };
  }

  const updates = Object.entries(body) as [SettingsKey, unknown][];
  const errors: string[] = [];

  for (const [key, value] of updates) {
    if (!KNOWN_KEYS.has(key)) {
      errors.push(`Unknown setting key: ${key}`);
      continue;
    }

    if (BOOLEAN_KEYS.has(key as SettingsKey)) {
      if (typeof value !== "boolean") {
        errors.push(`Invalid type for ${key}: expected boolean, got ${getActualType(value)}`);
      }
      continue;
    }

    const actualType = getActualType(value);
    if (value !== null && typeof value !== "string") {
      errors.push(`Invalid type for ${key}: expected string or null, got ${actualType}`);
    }

    if (RETENTION_DURATION_KEYS.has(key as SettingsKey) && value !== null) {
      const durationResult = validateDuration(value as string, key);
      if (!durationResult.valid) {
        errors.push(...durationResult.errors);
      } else if (
        key === SETTINGS.notifications.stale_after &&
        durationToMilliseconds(value as string)! < MIN_STALE_AFTER_MS
      ) {
        errors.push(`${key} must be at least 1 minute`);
      } else if (typeof value === "string" && DATA_RETENTION_KEYS.has(key as SettingsKey)) {
        const retentionService = request.app.get(DI_KEYS.RetentionService) as RetentionService;
        if (!(await retentionService.isApplicableDurationAsync(value))) {
          errors.push(`${key}: "${value}" is out of range for a retention policy`);
        }
      }
    }

    if (
      key === SETTINGS.notifications.temperature_unit &&
      !(TEMPERATURE_UNITS as readonly unknown[]).includes(value)
    ) {
      errors.push(`${key} must be one of ${TEMPERATURE_UNITS.join(", ")}`);
    }

    if (key === SETTINGS.notifications.heartbeat_url && typeof value === "string") {
      const error = validateHeartbeatUrl(value, key);
      if (error) {
        errors.push(error);
      }
    }

    if (key === SETTINGS.system.latitude && value !== null) {
      const error = validateCoordinate(value as string, key, -90, 90);
      if (error) {
        errors.push(error);
      }
    }

    if (key === SETTINGS.system.longitude && value !== null) {
      const error = validateCoordinate(value as string, key, -180, 180);
      if (error) {
        errors.push(error);
      }
    }
  }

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
    const updatedData = Object.fromEntries(updates) as Partial<SettingsSchema>;
    if (updates.length > 0) {
      await service.updateAsync(updatedData);
    }
    return {
      statusCode: 200,
      content: {
        data: maskSecrets(updatedData),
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
