const RANGE_FITS = ["clamp", "scale"] as const;
const BELOW_MINIMUM_RULES = ["raise", "off", "hold"] as const;

/** `clamp` cuts levels off at the range's ends; `scale` stretches 0 to 100 over the range. */
type RangeFit = (typeof RANGE_FITS)[number];

/**
 * What happens to a level below the minimum. `raise` lifts it to the minimum but leaves 0 off, `off`
 * turns the output off, and `hold` lifts every level to the minimum, 0 included.
 */
type BelowMinimumRule = (typeof BELOW_MINIMUM_RULES)[number];

/** Limits on the level an output action asks for, in whole percent. */
interface OutputRange {
  minimum: number;
  maximum: number;
  fit: RangeFit;
  belowMinimum: BelowMinimumRule;
}

/** Fits a level to a range, in whole percent. Without a range the level stays as it is. */
function applyOutputRange(level: number, range: OutputRange | null | undefined): number {
  if (range == null) {
    return level;
  }
  const { minimum, maximum, fit, belowMinimum } = range;
  if (level === 0 && belowMinimum !== "hold") {
    return 0;
  }
  const fitted =
    fit === "scale" ? minimum + (level * (maximum - minimum)) / 100 : Math.min(level, maximum);
  if (fitted < minimum) {
    return belowMinimum === "off" ? 0 : minimum;
  }
  return Math.round(fitted);
}

/** Checks an untrusted range. Returns it with defaults filled in, or what is wrong with it. */
function parseOutputRange(
  value: unknown,
): { range: OutputRange; errors: [] } | { range: null; errors: string[] } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { range: null, errors: ["Range must be an object."] };
  }

  const {
    minimum = 0,
    maximum = 100,
    fit = "clamp",
    belowMinimum = "raise",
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

export { applyOutputRange, parseOutputRange };
export type { BelowMinimumRule, OutputRange, RangeFit };
