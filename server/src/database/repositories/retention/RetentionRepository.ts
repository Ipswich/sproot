import type { IRetentionRepository } from "./IRetentionRepository";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import { Knex } from "knex";

/** SQLSTATE class 22 covers malformed and out-of-range values. */
const DATA_EXCEPTION_CLASS = "22";

export class RetentionRepository extends BaseKnexRepository implements IRetentionRepository {
  constructor(connection: Knex) {
    super(connection);
  }

  async replaceRetentionPoliciesAsync(
    tableNames: readonly string[],
    interval: string | null,
  ): Promise<void> {
    await this.connection.transaction(async (trx) => {
      for (const tableName of tableNames) {
        await trx.raw("SELECT remove_retention_policy(?::regclass, if_exists => true)", [
          tableName,
        ]);
        if (interval != null) {
          await trx.raw("SELECT add_retention_policy(?::regclass, drop_after => ?::interval)", [
            tableName,
            interval,
          ]);
        }
      }
    });
  }

  async getPolicyJobIdAsync(tableName: string): Promise<number | null> {
    const result = await this.connection<{ job_id: number }[]>("timescaledb_information.jobs")
      .select("job_id")
      .where("proc_name", "policy_retention")
      .where("hypertable_name", tableName)
      .first();

    return result?.job_id ?? null;
  }

  async runPolicyJobAsync(jobId: number): Promise<void> {
    await this.connection.raw("CALL run_job(?)", [jobId]);
  }

  async isApplicableIntervalAsync(interval: string): Promise<boolean> {
    try {
      await this.connection.raw("SELECT now() - ?::interval", [interval]);
      return true;
    } catch (error) {
      if (String((error as { code?: unknown }).code).startsWith(DATA_EXCEPTION_CLASS)) {
        return false;
      }
      throw error;
    }
  }
}
