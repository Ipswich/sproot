import { assert } from "chai";
import { Knex } from "knex";
import request from "supertest";
import { app, server } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";

const SENSOR_TABLES = ["sensor_data", "sensor_data_5m", "sensor_data_1h", "sensor_data_1d"];
const OUTPUT_TABLES = ["output_data", "output_data_5m", "output_data_1h", "output_data_1d"];
const SETTLE_TIMEOUT_MS = 5000;
const POLL_INTERVAL_MS = 50;

type RetentionKey = "sensors.data_retention" | "outputs.data_retention";

const RETENTION_SETTINGS: [RetentionKey, string[]][] = [
  ["sensors.data_retention", SENSOR_TABLES],
  ["outputs.data_retention", OUTPUT_TABLES],
];

let durationCounter = 0;

/**
 * Returns a duration no earlier PATCH in this file has used, so waiting for the jobs to show it
 * also waits for the reconcile that PATCH started. Every duration is longer than the seeded
 * history, so applying it never drops readings that later spec files query.
 */
function nextDuration(): string {
  durationCounter++;
  return `${400 + durationCounter} days`;
}

describe("Retention policies", function () {
  this.timeout(20000);

  let knex: Knex;
  const originalSettings: Partial<Record<RetentionKey, string | null>> = {};

  /** Maps each table that has a retention job to that job's drop_after interval. */
  async function getRetentionJobsAsync(tables: string[]): Promise<Record<string, string>> {
    const rows: { hypertable_name: string; drop_after: string }[] = await knex(
      "timescaledb_information.jobs",
    )
      .select("hypertable_name", knex.raw("config->>'drop_after' AS drop_after"))
      .where("proc_name", "policy_retention")
      .whereIn("hypertable_name", tables)
      .orderBy("hypertable_name");
    return Object.fromEntries(rows.map((row) => [row.hypertable_name, row.drop_after]));
  }

  function expectedJobs(tables: string[], dropAfter: string): Record<string, string> {
    return Object.fromEntries([...tables].sort().map((table) => [table, dropAfter]));
  }

  /** Retention is applied after the PATCH responds, so this polls until the jobs match. */
  async function waitForRetentionJobsAsync(
    tables: string[],
    expected: Record<string, string>,
  ): Promise<void> {
    const deadline = Date.now() + SETTLE_TIMEOUT_MS;
    let actual = await getRetentionJobsAsync(tables);
    while (JSON.stringify(actual) !== JSON.stringify(expected) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      actual = await getRetentionJobsAsync(tables);
    }
    assert.deepEqual(actual, expected, "Retention jobs did not reach the expected state");
  }

  async function patchSettingsAsync(body: Record<string, unknown>, status: number) {
    await request(server).patch("/api/v2/settings").send(body).expect(status);
  }

  before(async () => {
    knex = app.get(DI_KEYS.KnexConnection);
    const response = await request(server).get("/api/v2/settings").expect(200);
    for (const [key] of RETENTION_SETTINGS) {
      originalSettings[key] = response.body.content.data[key];
    }
  });

  after(async () => {
    await patchSettingsAsync(originalSettings, 200);
    for (const [key, tables] of RETENTION_SETTINGS) {
      const value = originalSettings[key];
      await waitForRetentionJobsAsync(tables, value ? expectedJobs(tables, value) : {});
    }
  });

  for (const [key, tables] of RETENTION_SETTINGS) {
    describe(key, () => {
      it("creates a retention job on the hypertable and each continuous aggregate", async () => {
        const duration = nextDuration();

        await patchSettingsAsync({ [key]: duration }, 200);

        await waitForRetentionJobsAsync(tables, expectedJobs(tables, duration));
      });

      it("replaces the jobs when the duration changes", async () => {
        const original = nextDuration();
        await patchSettingsAsync({ [key]: original }, 200);
        await waitForRetentionJobsAsync(tables, expectedJobs(tables, original));
        const replacement = nextDuration();

        await patchSettingsAsync({ [key]: replacement }, 200);

        await waitForRetentionJobsAsync(tables, expectedJobs(tables, replacement));
      });

      it("removes the jobs when the setting is cleared", async () => {
        const duration = nextDuration();
        await patchSettingsAsync({ [key]: duration }, 200);
        await waitForRetentionJobsAsync(tables, expectedJobs(tables, duration));

        await patchSettingsAsync({ [key]: null }, 200);

        await waitForRetentionJobsAsync(tables, {});
      });

      it("rejects a malformed duration and leaves the jobs unchanged", async () => {
        const duration = nextDuration();
        await patchSettingsAsync({ [key]: duration }, 200);
        await waitForRetentionJobsAsync(tables, expectedJobs(tables, duration));

        await patchSettingsAsync({ [key]: "forever" }, 400);

        assert.deepEqual(await getRetentionJobsAsync(tables), expectedJobs(tables, duration));
      });
    });
  }

  it("leaves the output jobs alone when only the sensor setting changes", async () => {
    const outputDuration = nextDuration();
    await patchSettingsAsync({ "outputs.data_retention": outputDuration }, 200);
    await waitForRetentionJobsAsync(OUTPUT_TABLES, expectedJobs(OUTPUT_TABLES, outputDuration));
    const sensorDuration = nextDuration();

    await patchSettingsAsync({ "sensors.data_retention": sensorDuration }, 200);

    await waitForRetentionJobsAsync(SENSOR_TABLES, expectedJobs(SENSOR_TABLES, sensorDuration));
    assert.deepEqual(
      await getRetentionJobsAsync(OUTPUT_TABLES),
      expectedJobs(OUTPUT_TABLES, outputDuration),
    );
  });
});
