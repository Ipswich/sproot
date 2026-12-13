/** TimescaleDB retention policy operations on hypertables and continuous aggregates. */
export interface IRetentionRepository {
  /**
   * Sets each table's retention policy to drop data older than the interval, or removes the
   * policies when the interval is null. Runs in one transaction, so a failure leaves every
   * table's previous policy in place.
   */
  replaceRetentionPoliciesAsync(
    tableNames: readonly string[],
    interval: string | null,
  ): Promise<void>;

  /** Returns the job id of the table's retention policy, or null when it has none. */
  getPolicyJobIdAsync(tableName: string): Promise<number | null>;

  /** Runs a TimescaleDB job immediately. */
  runPolicyJobAsync(jobId: number): Promise<void>;

  /** Returns whether PostgreSQL can parse the interval and subtract it from the current time. */
  isApplicableIntervalAsync(interval: string): Promise<boolean>;
}
