import { CHART_DOWNSAMPLE_OPTIONS } from "../../requests/queryTypes";

export const DOWNSAMPLE_UNITS = ["minutes", "hours", "days"] as const;

export function isPresetDownsample(downsample: string): boolean {
  return CHART_DOWNSAMPLE_OPTIONS.some(({ value }) => value === downsample);
}

/** Reads a resolution such as "45 minutes" or "2h". Anything else gives 15 minutes. */
export function parseDownsample(downsample: string): {
  amount: number;
  unit: (typeof DOWNSAMPLE_UNITS)[number];
} {
  const [, amount, letter] =
    /^(\d+)\s*(?:(m)(?:inutes?)?|(h)(?:ours?)?|(d)(?:ays?)?)$/i
      .exec(downsample.trim())
      ?.filter((group) => group !== undefined) ?? [];
  const unit = DOWNSAMPLE_UNITS.find((candidate) =>
    letter ? candidate.startsWith(letter.toLowerCase()) : false,
  );

  return unit
    ? { amount: Number(amount), unit }
    : { amount: 15, unit: "minutes" };
}
