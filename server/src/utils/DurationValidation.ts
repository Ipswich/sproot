export const VALID_DURATION_UNITS: Readonly<Set<string>> = new Set([
  "second",
  "seconds",
  "min",
  "mins",
  "minute",
  "minutes",
  "hour",
  "hours",
  "day",
  "days",
  "week",
  "weeks",
  "month",
  "months",
  "year",
  "years",
]);

const DURATION_REGEX = /^(\d+)\s+([a-zA-Z]+)$/;

const UNIT_MILLISECONDS: Readonly<Record<string, number>> = {
  second: 1_000,
  min: 60_000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 604_800_000,
  month: 2_592_000_000,
  year: 31_536_000_000,
};

/**
 * Converts a valid duration string like "10 minutes" to milliseconds, counting a month as 30 days
 * and a year as 365. Returns null for a string `validateDuration` rejects.
 */
export function durationToMilliseconds(value: string): number | null {
  if (!validateDuration(value).valid) {
    return null;
  }
  const [, amount, unit] = String(value).trim().match(DURATION_REGEX)!;
  const singular = unit!.endsWith("s") ? unit!.slice(0, -1) : unit!;
  return parseInt(amount!, 10) * UNIT_MILLISECONDS[singular]!;
}

export type DurationValidation = { valid: true } | { valid: false; errors: string[] };

/**
 * Validates and normalizes a duration string like "30 days".
 * Returns { valid: true } on success, or { valid: false; errors } with
 * descriptive error messages.
 */
export function validateDuration(value: string, context?: string): DurationValidation {
  const trimmed = String(value).trim();
  if (trimmed.length === 0) {
    return {
      valid: false,
      errors: [context ? `${context} is empty` : "Duration is empty"],
    };
  }

  const match = trimmed.match(DURATION_REGEX);
  if (!match) {
    return {
      valid: false,
      errors: [
        `${context ? `${context}: ` : ""}"${value}" does not match expected format "N unit" (e.g., "30 days")`,
      ],
    };
  }

  const amount = parseInt(match[1]!, 10);
  const unit = match[2]!;

  if (amount <= 0) {
    return {
      valid: false,
      errors: [`${context ? `${context}: ` : ""}Duration amount must be positive, got ${amount}`],
    };
  }

  if (!VALID_DURATION_UNITS.has(unit)) {
    return {
      valid: false,
      errors: [`${context ? `${context}: ` : ""}Unknown time unit "${unit}"`],
    };
  }

  return { valid: true };
}
