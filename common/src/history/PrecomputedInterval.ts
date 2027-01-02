/** The chart intervals whose averages the server computes ahead of time. Others are computed from the recorded data. */
export const PRECOMPUTED_INTERVALS = ["5m", "1h", "1d"] as const;
export type PrecomputedInterval = (typeof PRECOMPUTED_INTERVALS)[number];

export function isPrecomputedInterval(interval: string): interval is PrecomputedInterval {
  return PRECOMPUTED_INTERVALS.some((precomputed) => precomputed === interval);
}
