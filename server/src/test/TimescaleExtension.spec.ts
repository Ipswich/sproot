import { assert } from "chai";
import { Knex } from "knex";
import { app } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { SystemRepository } from "../database/repositories/system/SystemRepository";

const REFRESHED_VIEW = "sensor_data_5m";
const POLL_INTERVAL_MS = 500;

type JobStats = { started: boolean; last_run_status: string | null };

describe("TimescaleDB extension", function () {
  this.timeout(90000);

  let knex: Knex;

  before(() => {
    knex = app.get(DI_KEYS.KnexConnection);
  });

  it("is at the version the Postgres image provides", async () => {
    const rows: { name: string; installed_version: string; default_version: string }[] = await knex(
      "pg_available_extensions",
    )
      .select("name", "installed_version", "default_version")
      .whereIn("name", ["timescaledb", "timescaledb_toolkit"])
      .orderBy("name");

    assert.lengthOf(rows, 2);
    for (const row of rows) {
      assert.equal(row.installed_version, row.default_version, row.name);
    }
  });

  it("lists every background job with its run counts", async () => {
    const expected: { job_id: number; proc_name: string; hypertable_name: string | null }[] =
      await knex("timescaledb_information.jobs")
        .select("job_id", "proc_name", "hypertable_name")
        .orderBy("job_id");

    const jobs = await new SystemRepository(knex).getDatabaseJobRunsAsync();

    assert.isNotEmpty(jobs);
    assert.deepEqual(
      jobs.map(({ id, name, hypertable }) => ({ id, name, hypertable })),
      expected.map((row) => ({
        id: row.job_id,
        name: row.proc_name,
        hypertable: row.hypertable_name,
      })),
    );
    for (const job of jobs) {
      assert.isAtLeast(job.successes, 0);
      assert.isAtLeast(job.failures, 0);
    }
    assert.isTrue(jobs.some((job) => job.name === "policy_retention" && job.hypertable !== null));
  });

  /** The test seed pauses the refresh policies, so this test schedules one and pauses it again. */
  it("runs a continuous aggregate refresh policy through the scheduler", async () => {
    const { job_id: jobId }: { job_id: number } = await knex("timescaledb_information.jobs")
      .select("job_id")
      .where({ proc_name: "policy_refresh_continuous_aggregate", hypertable_name: REFRESHED_VIEW })
      .first();
    const sinceResult = await knex.raw<{ rows: { since: Date }[] }>("SELECT now() AS since");
    const since = sinceResult.rows[0]!.since;
    const getStatsAsync = async (): Promise<JobStats> =>
      knex("timescaledb_information.job_stats")
        .select(knex.raw("last_run_started_at >= ? AS started", [since]), "last_run_status")
        .where("job_id", jobId)
        .first();

    // last_run_status is null from the moment a run starts until it finishes. job_status cannot mark
    // the end of a run, since it reads "Running" only while the worker's pg_stat_activity row is active.
    let stats: JobStats;
    try {
      await knex.raw("SELECT alter_job(?, scheduled => true, next_start => now())", [jobId]);
      stats = await getStatsAsync();
      while (!stats.started || stats.last_run_status === null) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        stats = await getStatsAsync();
      }
    } finally {
      await knex.raw("SELECT alter_job(?, scheduled => false)", [jobId]);
    }

    assert.equal(stats.last_run_status, "Success");
  });
});
