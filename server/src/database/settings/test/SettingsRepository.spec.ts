import { assert } from "chai";
import sinon from "sinon";
import { Knex } from "knex";
import { SettingsRepository } from "../SettingsRepository";
import { DEFAULTS } from "../SettingsDefaults";
import { SETTINGS, type SettingsKey } from "../SettingsSchema";
import { decrypt, encrypt } from "@sproot/common/utility/Crypto";

const CHAIN_METHODS = [
  "select",
  "where",
  "whereRaw",
  "whereBetween",
  "whereIn",
  "whereNull",
  "whereNotNull",
  "distinct",
  "orderBy",
  "limit",
  "groupByRaw",
  "join",
  "insert",
  "del",
  "update",
  "count",
  "onConflict",
  "merge",
] as const;

type FakeBuilder = Record<
  (typeof CHAIN_METHODS)[number] | "returning" | "first" | "toQuery" | "then",
  sinon.SinonStub
>;
type FakeKnex = ((tableName?: string) => FakeBuilder) & { raw: (sql: string) => unknown };

function createQueryBuilderStub(rows: unknown[]): FakeBuilder {
  const builder = {} as FakeBuilder;
  builder.then = sinon
    .stub()
    .callsFake((onfulfilled: (value: unknown) => unknown) =>
      Promise.resolve(rows).then(onfulfilled),
    );
  for (const method of CHAIN_METHODS) {
    builder[method] = sinon.stub().callsFake(() => builder);
  }
  builder.returning = sinon.stub().callsFake((_returning: string[]) => builder);
  builder.first = sinon.stub().callsFake(() => Promise.resolve(rows[0] ?? undefined));
  builder.toQuery = sinon.stub().returns("SELECT * FROM test");
  return builder;
}

function createKnexStub(rows: unknown[]): FakeKnex {
  const builder = createQueryBuilderStub(rows);
  return Object.assign((_tableName?: string) => builder, {
    raw: (sql: string) => ({
      toQuery: () => sql,
      then: (onfulfilled: (value: unknown) => unknown) =>
        Promise.resolve({ rows: [{ count: 1 }] }).then(onfulfilled),
    }),
  });
}

describe("SettingsRepository", () => {
  describe("get", () => {
    it("should return the value for an existing key", async () => {
      const rows = [{ key: SETTINGS.sensors.data_retention, value: "30 days" }];
      const knex = createKnexStub(rows);
      const repo = new SettingsRepository(knex as unknown as Knex);

      const result = await repo.getAsync(SETTINGS.sensors.data_retention);

      assert.equal(result, "30 days");
    });

    it("should return undefined for a non-existent key", async () => {
      const rows: unknown[] = [];
      const knex = createKnexStub(rows);
      const repo = new SettingsRepository(knex as unknown as Knex);

      const result = await repo.getAsync(SETTINGS.sensors.data_retention);

      assert.isUndefined(result);
    });
  });

  describe("getMany", () => {
    it("should return values for existing keys", async () => {
      const rows = [
        { key: SETTINGS.sensors.data_retention, value: "30 days" },
        { key: SETTINGS.outputs.data_retention, value: "60 days" },
      ];
      const knex = createKnexStub(rows);
      const repo = new SettingsRepository(knex as unknown as Knex);

      const result = await repo.getManyAsync([
        SETTINGS.sensors.data_retention,
        SETTINGS.outputs.data_retention,
      ]);

      assert.equal(result[SETTINGS.sensors.data_retention], "30 days");
      assert.equal(result[SETTINGS.outputs.data_retention], "60 days");
    });

    it("should return undefined for missing keys", async () => {
      const rows = [{ key: SETTINGS.sensors.data_retention, value: "30 days" }];
      const knex = createKnexStub(rows);
      const repo = new SettingsRepository(knex as unknown as Knex);

      const result = await repo.getManyAsync([
        SETTINGS.sensors.data_retention,
        SETTINGS.outputs.data_retention,
      ]);

      assert.equal(result[SETTINGS.sensors.data_retention], "30 days");
      assert.isUndefined(result[SETTINGS.outputs.data_retention]);
    });
  });

  describe("getAll", () => {
    it("should return all settings as a map", async () => {
      const rows = [
        { key: SETTINGS.sensors.data_retention, value: "30 days" },
        { key: SETTINGS.outputs.data_retention, value: "60 days" },
      ];
      const knex = createKnexStub(rows);
      const repo = new SettingsRepository(knex as unknown as Knex);

      const result = await repo.getAllAsync();

      assert.equal(result[SETTINGS.sensors.data_retention], "30 days");
      assert.equal(result[SETTINGS.outputs.data_retention], "60 days");
    });

    it("should exclude unknown keys from the result", async () => {
      const rows = [
        { key: SETTINGS.sensors.data_retention, value: "30 days" },
        { key: "unknown.foo", value: "bar" },
      ];
      const knex = createKnexStub(rows);
      const repo = new SettingsRepository(knex as unknown as Knex);

      const result = await repo.getAllAsync();

      assert.equal(result[SETTINGS.sensors.data_retention], "30 days");
      const keys = Object.keys(result) as SettingsKey[];
      assert.equal(keys.length, 11);
      assert.deepEqual(keys.sort(), [
        SETTINGS.notifications.episode_retention,
        SETTINGS.notifications.heartbeat_url,
        SETTINGS.notifications.max_delivery_age,
        SETTINGS.notifications.stale_after,
        SETTINGS.notifications.temperature_unit,
        SETTINGS.outputs.data_retention,
        SETTINGS.sensors.data_retention,
        SETTINGS.system.backup_retention,
        SETTINGS.system.latitude,
        SETTINGS.system.log_debug,
        SETTINGS.system.longitude,
      ]);
    });

    it("should return all undefined when no settings exist", async () => {
      const rows: unknown[] = [];
      const knex = createKnexStub(rows);
      const repo = new SettingsRepository(knex as unknown as Knex);

      const result = await repo.getAllAsync();

      for (const key of Object.values(SETTINGS.sensors) as SettingsKey[]) {
        assert.isUndefined(result[key]);
      }
      for (const key of Object.values(SETTINGS.outputs) as SettingsKey[]) {
        assert.isUndefined(result[key]);
      }
      for (const key of Object.values(SETTINGS.system) as SettingsKey[]) {
        assert.isUndefined(result[key]);
      }
      for (const key of Object.values(SETTINGS.notifications) as SettingsKey[]) {
        assert.isUndefined(result[key]);
      }
      assert.equal(
        Object.keys(result).length,
        11,
        "getAll must return exactly all known setting keys",
      );
    });
  });

  describe("secret settings", () => {
    let savedSecret: string | undefined;
    before(() => {
      savedSecret = process.env["ENCRYPTION_KEY"];
      process.env["ENCRYPTION_KEY"] = "settings test secret";
    });
    after(() => {
      if (savedSecret === undefined) {
        delete process.env["ENCRYPTION_KEY"];
      } else {
        process.env["ENCRYPTION_KEY"] = savedSecret;
      }
    });

    it("stores the heartbeat URL encrypted and reads it back decrypted", async () => {
      const knex = createKnexStub([]);
      const repo = new SettingsRepository(knex as unknown as Knex);

      await repo.setAsync(SETTINGS.notifications.heartbeat_url, "https://hc-ping.com/secret");

      const stored = JSON.parse(knex("settings").insert.firstCall.args[0].value) as string;
      assert.notInclude(stored, "secret");
      assert.equal(decrypt(stored, process.env["ENCRYPTION_KEY"]!), "https://hc-ping.com/secret");

      const reader = new SettingsRepository(
        createKnexStub([
          { key: SETTINGS.notifications.heartbeat_url, value: stored },
        ]) as unknown as Knex,
      );
      assert.equal(
        await reader.getAsync(SETTINGS.notifications.heartbeat_url),
        "https://hc-ping.com/secret",
      );
      assert.equal(
        (await reader.getAllAsync())[SETTINGS.notifications.heartbeat_url],
        "https://hc-ping.com/secret",
      );
    });

    it("reads a heartbeat URL it cannot decrypt as null, and stores null as is", async () => {
      const reader = new SettingsRepository(
        createKnexStub([
          {
            key: SETTINGS.notifications.heartbeat_url,
            value: encrypt("https://hc-ping.com/secret", "another secret"),
          },
        ]) as unknown as Knex,
      );
      assert.isNull(await reader.getAsync(SETTINGS.notifications.heartbeat_url));

      const knex = createKnexStub([]);
      await new SettingsRepository(knex as unknown as Knex).setAsync(
        SETTINGS.notifications.heartbeat_url,
        null,
      );
      assert.notEqual(knex("settings").insert.firstCall.args[0].value, null);
      assert.notInclude(String(knex("settings").insert.firstCall.args[0].value), "hc-ping");
    });
  });

  describe("set", () => {
    it("should serialize and store a string value", async () => {
      const knex = createKnexStub([]);
      const repo = new SettingsRepository(knex as unknown as Knex);

      await repo.setAsync(SETTINGS.sensors.data_retention, "45 days");

      const builder = knex("settings");
      assert.isTrue(builder.insert.calledOnce);
      const insertArgs = builder.insert.firstCall.args[0];
      assert.equal(insertArgs.key, SETTINGS.sensors.data_retention);
      assert.deepEqual(insertArgs.value, JSON.stringify("45 days"));
    });

    it("should serialize and store an object value", async () => {
      const knex = createKnexStub([]);
      const repo = new SettingsRepository(knex as unknown as Knex);
      const objValue = { enabled: true, threshold: 75 };

      await repo.setAsync(SETTINGS.sensors.data_retention, objValue as unknown as string);

      const builder = knex("settings");
      assert.isTrue(builder.insert.calledOnce);
      const insertArgs = builder.insert.firstCall.args[0];
      assert.equal(insertArgs.key, SETTINGS.sensors.data_retention);
      assert.deepEqual(insertArgs.value, { enabled: true, threshold: 75 });
    });

    it("should upsert — call onConflict().merge() for existing key", async () => {
      const knex = createKnexStub([]);
      const repo = new SettingsRepository(knex as unknown as Knex);

      await repo.setAsync(SETTINGS.sensors.data_retention, "45 days");

      const builder = knex("settings");
      assert.isTrue(builder.insert.calledOnce);
      const insertArgs = builder.insert.firstCall.args[0];
      assert.equal(insertArgs.key, SETTINGS.sensors.data_retention);
      assert.equal(insertArgs.value, JSON.stringify("45 days"));
      assert.isTrue(builder.onConflict.calledOnce);
      assert.equal(builder.onConflict.firstCall.args[0], "key");
      assert.isTrue(builder.merge.calledOnce);
    });

    it("should store null values as json null", async () => {
      const knex = createKnexStub([]);
      const repo = new SettingsRepository(knex as unknown as Knex);

      await repo.setAsync(SETTINGS.system.latitude, null);

      const builder = knex("settings");
      assert.isTrue(builder.insert.calledOnce);
      const insertArgs = builder.insert.firstCall.args[0];
      assert.equal(insertArgs.key, SETTINGS.system.latitude);
      assert.equal(insertArgs.value.toQuery(), "'null'::jsonb");
    });

    it("should store boolean values without stringifying them", async () => {
      const knex = createKnexStub([]);
      const repo = new SettingsRepository(knex as unknown as Knex);

      await repo.setAsync(SETTINGS.system.log_debug, true);

      const builder = knex("settings");
      assert.isTrue(builder.insert.calledOnce);
      const insertArgs = builder.insert.firstCall.args[0];
      assert.equal(insertArgs.key, SETTINGS.system.log_debug);
      assert.strictEqual(insertArgs.value, true);
    });
  });

  describe("exists", () => {
    it("should return true for an existing key", async () => {
      const rows = [{ count: 1 }];
      const knex = createKnexStub(rows);
      const repo = new SettingsRepository(knex as unknown as Knex);

      const result = await repo.existsAsync(SETTINGS.sensors.data_retention);

      assert.isTrue(result);
    });

    it("should return false for a non-existent key", async () => {
      const rows = [{ count: 0 }];
      const knex = createKnexStub(rows);
      const repo = new SettingsRepository(knex as unknown as Knex);

      const result = await repo.existsAsync("nonexistent.key");

      assert.isFalse(result);
    });
  });

  describe("delete", () => {
    it("should delete a setting by key", async () => {
      const knex = createKnexStub([]);
      const repo = new SettingsRepository(knex as unknown as Knex);

      await repo.deleteAsync(SETTINGS.sensors.data_retention);

      const builder = knex("settings");
      assert.isTrue(builder.del.calledOnce);
    });
  });

  describe("syncDefaultsAsync", () => {
    /** Returns the stub that receives the inserted rows. */
    async function syncAsync(existingKeys: string[]): Promise<sinon.SinonStub> {
      const knex = createKnexStub([]);
      const repo = new SettingsRepository(knex as unknown as Knex);
      sinon.stub(repo, "existsAsync").callsFake(async (key) => existingKeys.includes(key));
      await repo.syncDefaultsAsync();
      return knex("settings").insert;
    }

    const getInsertedRows = (insert: sinon.SinonStub) =>
      insert.firstCall.args[0] as { key: string; value: unknown }[];

    it("inserts every default when none exist", async () => {
      const insert = await syncAsync([]);

      const values = new Map(getInsertedRows(insert).map(({ key, value }) => [key, value]));
      assert.sameMembers(
        [...values.keys()],
        DEFAULTS.map(({ key }) => key),
      );
      assert.equal(values.get(SETTINGS.sensors.data_retention), JSON.stringify("2 years"));
      assert.equal(values.get(SETTINGS.outputs.data_retention), JSON.stringify("2 years"));
      assert.equal(values.get(SETTINGS.system.backup_retention), JSON.stringify("30 days"));
      assert.strictEqual(values.get(SETTINGS.system.log_debug), false);
      assert.exists(values.get(SETTINGS.system.latitude));
      assert.exists(values.get(SETTINGS.system.longitude));
    });

    it("inserts only the defaults that do not exist", async () => {
      const insert = await syncAsync([SETTINGS.sensors.data_retention]);

      assert.sameMembers(
        getInsertedRows(insert).map(({ key }) => key),
        DEFAULTS.map(({ key }) => key).filter((key) => key !== SETTINGS.sensors.data_retention),
      );
    });

    it("inserts nothing when every default exists", async () => {
      const insert = await syncAsync(DEFAULTS.map(({ key }) => key));

      assert.isFalse(insert.called);
    });
  });
});
