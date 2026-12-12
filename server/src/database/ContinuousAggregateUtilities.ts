import { Knex } from "knex";

const LOCK_NOT_AVAILABLE = "55P03";

export type RefreshOptions = {
  /** Start of the window to refresh. Omitted or null refreshes from the earliest data. */
  windowStart?: string | null;
  /** End of the window to refresh. Omitted or null refreshes up to the latest data. */
  windowEnd?: string | null;
  maxAttempts?: number;
  retryDelayMs?: number;
};

/** Stops TimescaleDB from scheduling further runs of every continuous aggregate refresh policy. */
export async function pauseContinuousAggregatePoliciesAsync(knex: Knex): Promise<void> {
  await knex.raw(`
    SELECT alter_job(job_id, scheduled => false)
    FROM timescaledb_information.jobs
    WHERE proc_name = 'policy_refresh_continuous_aggregate';
  `);
}

/**
 * Refreshes a continuous aggregate, retrying while another refresh of it holds the lock.
 * TimescaleDB fails a concurrent refresh immediately instead of waiting for the lock.
 */
export async function refreshContinuousAggregateAsync(
  knex: Knex,
  viewName: string,
  {
    windowStart = null,
    windowEnd = null,
    maxAttempts = 40,
    retryDelayMs = 500,
  }: RefreshOptions = {},
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await knex.raw("CALL refresh_continuous_aggregate(?, ?::timestamptz, ?::timestamptz);", [
        viewName,
        windowStart,
        windowEnd,
      ]);
      return;
    } catch (error) {
      if (!isLockNotAvailableError(error) || attempt >= maxAttempts) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
}

function isLockNotAvailableError(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === LOCK_NOT_AVAILABLE;
}
