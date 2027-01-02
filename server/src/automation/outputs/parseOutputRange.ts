import {
  BELOW_MINIMUM_RULES,
  BelowMinimumRule,
  OutputRange,
  RANGE_FITS,
  RangeFit,
} from "@sproot/common/automation/OutputRange";

/** Checks an untrusted range. Returns it with defaults filled in, or what is wrong with it. */
export function parseOutputRange(
  value: unknown,
): { range: OutputRange; errors: [] } | { range: null; errors: string[] } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { range: null, errors: ["Range must be an object."] };
  }

  const {
    minimum = 0,
    maximum = 100,
    fit = "clamp",
    belowMinimum = "hold",
  } = value as Record<string, unknown>;
  const errors: string[] = [];
  if (!isLevel(minimum)) {
    errors.push("Range minimum must be a whole number from 0 to 100.");
  }
  if (!isLevel(maximum)) {
    errors.push("Range maximum must be a whole number from 0 to 100.");
  }
  if (isLevel(minimum) && isLevel(maximum) && minimum > maximum) {
    errors.push("Range minimum cannot be above its maximum.");
  }
  if (!RANGE_FITS.includes(fit as RangeFit)) {
    errors.push(`Range fit must be one of: ${RANGE_FITS.join(", ")}.`);
  }
  if (!BELOW_MINIMUM_RULES.includes(belowMinimum as BelowMinimumRule)) {
    errors.push(`Range belowMinimum must be one of: ${BELOW_MINIMUM_RULES.join(", ")}.`);
  }

  if (errors.length > 0) {
    return { range: null, errors };
  }
  return { range: { minimum, maximum, fit, belowMinimum } as OutputRange, errors: [] };
}

function isLevel(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
}
