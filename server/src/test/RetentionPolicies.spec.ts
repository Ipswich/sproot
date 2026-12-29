import { assert } from "chai";
import { Knex } from "knex";
import request from "supertest";
import { app, server } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import sinon from "sinon";
import { RetentionRepository } from "../database/repositories/retention/RetentionRepository";
import { SettingsRepository } from "../database/settings/SettingsRepository";

const SENSOR_TABLES = ["sensor_data", "sensor_data_5m", "sensor_data_1h", "sensor_data_1d"];
const OUTPUT_TABLES = [
  "output_data",
  "output_data_5m",
  "output_data_1h",
  "output_data_1d",
  "output_power_5m",
  "output_power_1h",
  "output_power_1d",
];

type RetentionKey = "sensors.data_retention" | "outputs.data_retention";

const RETENTION_SETTINGS: [RetentionKey, string[]][] = [
  ["sensors.data_retention", SENSOR_TABLES],
  ["outputs.data_retention", OUTPUT_TABLES],
];

/**
 * Every duration is longer than the seeded history, so applying one never drops readings that
 * later spec files query.
 */
const DURATION_A = "401 days";
const DURATION_B = "402 days";
const DURATION_C = "403 days";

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

  async function assertRetentionJobsAsync(tables: string[], dropAfter: string | null) {
    assert.deepEqual(
      await getRetentionJobsAsync(tables),
      dropAfter == null ? {} : expectedJobs(tables, dropAfter),
    );
  }

  async function patchSettingsAsync(body: Record<string, unknown>, status: number) {
    return request(server).patch("/api/v2/settings").send(body).expect(status);
  }

  async function getSettingAsync(key: RetentionKey): Promise<string | null> {
    const response = await request(server).get("/api/v2/settings").expect(200);
    return response.body.content.data[key];
  }

  before(async () => {
    knex = app.get(DI_KEYS.KnexConnection);
    for (const [key] of RETENTION_SETTINGS) {
      originalSettings[key] = await getSettingAsync(key);
    }
  });

  after(async () => {
    await patchSettingsAsync(originalSettings, 200);
    for (const [key, tables] of RETENTION_SETTINGS) {
      await assertRetentionJobsAsync(tables, originalSettings[key] ?? null);
    }
  });

  for (const [key, tables] of RETENTION_SETTINGS) {
    describe(key, () => {
      it("creates a retention job on the hypertable and each continuous aggregate", async () => {
        await patchSettingsAsync({ [key]: DURATION_A }, 200);

        await assertRetentionJobsAsync(tables, DURATION_A);
      });

      it("replaces the jobs when the duration changes", async () => {
        await patchSettingsAsync({ [key]: DURATION_A }, 200);

        await patchSettingsAsync({ [key]: DURATION_B }, 200);

        await assertRetentionJobsAsync(tables, DURATION_B);
      });

      it("removes the jobs when the setting is cleared", async () => {
        await patchSettingsAsync({ [key]: DURATION_A }, 200);

        await patchSettingsAsync({ [key]: null }, 200);

        await assertRetentionJobsAsync(tables, null);
      });

      it("ends with the last value when PATCHes follow each other without a pause", async () => {
        await patchSettingsAsync({ [key]: DURATION_A }, 200);
        await patchSettingsAsync({ [key]: DURATION_A }, 200);

        await patchSettingsAsync({ [key]: DURATION_B }, 200);

        await assertRetentionJobsAsync(tables, DURATION_B);
      });

      it("ends with the stored value when PATCHes arrive at the same time", async () => {
        await Promise.all([
          patchSettingsAsync({ [key]: DURATION_A }, 200),
          patchSettingsAsync({ [key]: DURATION_B }, 200),
          patchSettingsAsync({ [key]: DURATION_C }, 200),
        ]);

        const stored = await getSettingAsync(key);
        assert.include([DURATION_A, DURATION_B, DURATION_C], stored);
        await assertRetentionJobsAsync(tables, stored);
      });

      it("rejects a malformed duration and leaves the jobs unchanged", async () => {
        await patchSettingsAsync({ [key]: DURATION_A }, 200);

        await patchSettingsAsync({ [key]: "forever" }, 400);

        await assertRetentionJobsAsync(tables, DURATION_A);
      });

      it("rejects a duration PostgreSQL cannot apply and leaves the setting and jobs unchanged", async () => {
        await patchSettingsAsync({ [key]: DURATION_A }, 200);

        for (const duration of ["200000000 years", "7000 years", "99999999999 days"]) {
          const response = await patchSettingsAsync({ [key]: duration }, 400);
          assert.include(response.body.error.details.join(" "), key);
        }

        assert.equal(await getSettingAsync(key), DURATION_A);
        await assertRetentionJobsAsync(tables, DURATION_A);
      });

      describe("when applying the change fails", () => {
        let stub: sinon.SinonStub | undefined;
        let latitude: string | null;

        beforeEach(async () => {
          await patchSettingsAsync({ [key]: DURATION_A }, 200);
          const response = await request(server).get("/api/v2/settings").expect(200);
          latitude = response.body.content.data["system.latitude"];
        });

        afterEach(() => {
          stub?.restore();
          stub = undefined;
        });

        it("returns 503 and stores nothing when the policies cannot be replaced", async () => {
          stub = sinon
            .stub(RetentionRepository.prototype, "replaceRetentionPoliciesAsync")
            .rejects(new Error("replace failed"));

          const response = await patchSettingsAsync(
            { "system.latitude": "12.5", [key]: DURATION_B },
            503,
          );
          stub.restore();

          assert.include(response.body.error.details.join(" "), "replace failed");
          assert.equal(await getSettingAsync(key), DURATION_A);
          const settings = await request(server).get("/api/v2/settings").expect(200);
          assert.equal(settings.body.content.data["system.latitude"], latitude);
          await assertRetentionJobsAsync(tables, DURATION_A);
        });

        it("rolls the new policies back when the setting cannot be saved", async () => {
          stub = sinon
            .stub(SettingsRepository.prototype, "setAsync")
            .rejects(new Error("save failed"));

          await patchSettingsAsync({ [key]: DURATION_B }, 503);
          stub.restore();

          assert.equal(await getSettingAsync(key), DURATION_A);
          await assertRetentionJobsAsync(tables, DURATION_A);
        });
      });
    });
  }

  it("leaves the output jobs alone when only the sensor setting changes", async () => {
    await patchSettingsAsync({ "outputs.data_retention": DURATION_A }, 200);

    await patchSettingsAsync({ "sensors.data_retention": DURATION_B }, 200);

    await assertRetentionJobsAsync(SENSOR_TABLES, DURATION_B);
    await assertRetentionJobsAsync(OUTPUT_TABLES, DURATION_A);
  });

  describe("RetentionRepository", () => {
    let repository: RetentionRepository;

    before(() => {
      repository = new RetentionRepository(knex);
    });

    afterEach(async () => {
      await repository.replaceRetentionPoliciesAsync(SENSOR_TABLES, DURATION_A);
    });

    it("keeps every existing policy when one table's new policy cannot be added", async () => {
      await repository.replaceRetentionPoliciesAsync(SENSOR_TABLES, DURATION_A);

      let error: unknown;
      try {
        await repository.replaceRetentionPoliciesAsync(
          [...SENSOR_TABLES, "not_a_hypertable"],
          DURATION_B,
        );
      } catch (e) {
        error = e;
      }

      assert.exists(error);
      await assertRetentionJobsAsync(SENSOR_TABLES, DURATION_A);
    });

    it("keeps every existing policy when the interval is out of range", async () => {
      await repository.replaceRetentionPoliciesAsync(SENSOR_TABLES, DURATION_A);

      let error: unknown;
      try {
        await repository.replaceRetentionPoliciesAsync(SENSOR_TABLES, "200000000 years");
      } catch (e) {
        error = e;
      }

      assert.exists(error);
      await assertRetentionJobsAsync(SENSOR_TABLES, DURATION_A);
    });

    it("binds the interval as a parameter", async () => {
      let error: unknown;
      try {
        await repository.replaceRetentionPoliciesAsync(SENSOR_TABLES, "1 day'); DROP TABLE x; --");
      } catch (e) {
        error = e;
      }

      assert.match(String(error), /invalid input syntax for type interval/);
      await assertRetentionJobsAsync(SENSOR_TABLES, DURATION_A);
    });

    it("returns the job id of a table's policy, or null when it has none", async () => {
      await repository.replaceRetentionPoliciesAsync(SENSOR_TABLES, DURATION_A);
      const row = await knex("timescaledb_information.jobs")
        .select("job_id")
        .where({ proc_name: "policy_retention", hypertable_name: "sensor_data" })
        .first();

      assert.equal(await repository.getPolicyJobIdAsync("sensor_data"), row.job_id);
      assert.isNull(await repository.getPolicyJobIdAsync("sensors"));
    });

    it("accepts durations PostgreSQL can subtract from now and rejects the rest", async () => {
      assert.isTrue(await repository.isApplicableIntervalAsync("30 days"));
      assert.isTrue(await repository.isApplicableIntervalAsync("5000 years"));
      assert.isFalse(await repository.isApplicableIntervalAsync("7000 years"));
      assert.isFalse(await repository.isApplicableIntervalAsync("200000000 years"));
      assert.isFalse(await repository.isApplicableIntervalAsync("99999999999 days"));
      assert.isFalse(await repository.isApplicableIntervalAsync("forever"));
    });
  });
});
