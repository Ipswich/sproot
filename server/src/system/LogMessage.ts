/** Prefix of the structured fields that describe what a log record is about. */
export const LOG_FIELD_PREFIX = "sproot.";

/** Field that carries the error of a log record. */
export const LOG_ERROR_FIELD = "err";

/**
 * A log record's message with its error and `sproot.*` fields appended, for logs read as text:
 * `Failed to read sensor: timeout (sproot.sensor.id=3 sproot.sensor.model=BME280)`.
 */
export function formatLogMessage(info: Record<string, unknown>): string {
  let text = typeof info["message"] === "string" ? info["message"] : String(info["message"] ?? "");

  const error = describeError(info[LOG_ERROR_FIELD]);
  if (error !== undefined) {
    text += `: ${error}`;
  }

  const fields = Object.entries(info)
    .filter(([key, value]) => key.startsWith(LOG_FIELD_PREFIX) && value !== undefined)
    .map(([key, value]) => `${key}=${formatFieldValue(value)}`);
  if (fields.length > 0) {
    text += ` (${fields.join(" ")})`;
  }

  return text;
}

function describeError(error: unknown): string | undefined {
  if (error == null) {
    return undefined;
  }
  if (error instanceof Error) {
    return error.message || error.name;
  }
  if (typeof error === "object" && typeof (error as { message?: unknown }).message === "string") {
    return (error as { message: string }).message;
  }
  return formatFieldValue(error);
}

function formatFieldValue(value: unknown): string {
  if (typeof value === "string") {
    return /^[^\s"]+$/.test(value) ? value : JSON.stringify(value);
  }
  if (value !== null && typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}
