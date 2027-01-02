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

export { applyOutputRange, BELOW_MINIMUM_RULES, RANGE_FITS };
export type { BelowMinimumRule, OutputRange, RangeFit };
