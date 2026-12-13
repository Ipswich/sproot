import { assert } from "chai";
import { Knex } from "knex";
import { CronJob } from "cron";
import { app } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { ISprootDB } from "../database/ISprootDB";
import { HistoryPurgeService } from "../history/HistoryPurgeService";
import type {
  HistoryPurgeEntry,
  HistoryTable,
} from "../database/repositories/history-purge/IHistoryPurgeRepository";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("History purge", function () {
  this.timeout(10000);

  let knex: Knex;
  let sprootDB: ISprootDB;
  const silentLogger = {
    info: () => {},
    debug: () => {},
    error: () => {},
  } as unknown as import("winston").Logger;

  before(() => {
    knex = app.get(DI_KEYS.KnexConnection);
    sprootDB = app.get(DI_KEYS.SprootDB);
    (app.get(DI_KEYS.HistoryPurgeCronJob) as CronJob).stop();
  });

  after(() => {
    (app.get(DI_KEYS.HistoryPurgeCronJob) as CronJob).start();
  });

  async function insertSubcontrollerAsync(): Promise<number> {
    const [row] = await knex("subcontrollers")
      .insert({ name: "Purge Test", type: "ESP32", hostName: "purge-test.local" })
      .returning("id");
    return row.id;
  }

  async function insertOutputAsync(subcontrollerId: number | null = null): Promise<number> {
    const [row] = await knex("outputs")
      .insert({
        model: "ESP32_PCA9685",
        subcontroller_id: subcontrollerId,
        address: "0x40",
        name: "Purge Test Output",
        color: "#000000",
        pin: "0",
        isPwm: false,
        isInvertedPwm: false,
        automationTimeout: 0,
      })
      .returning("id");
    return row.id;
  }

  async function insertSensorAsync(subcontrollerId: number | null = null): Promise<number> {
    const [row] = await knex("sensors")
      .insert({
        model: "BME280",
        subcontroller_id: subcontrollerId,
        address: "0x77",
        name: "Purge Test Sensor",
        color: "#000000",
      })
      .returning("id");
    return row.id;
  }

  /** Inserts one row per hour for `days` days, ending now. */
  async function insertHistoryAsync(table: HistoryTable, deviceId: number, days: number) {
    const now = Date.now();
    const rows = [];
    for (let hour = days * 24; hour > 0; hour--) {
      const logTime = new Date(now - hour * 60 * 60 * 1000);
      rows.push(
        table === "output_data"
          ? { output_id: deviceId, value: 50, controlMode: "manual", logTime }
          : { sensor_id: deviceId, metric: "temperature", data: 20, units: "°C", logTime },
      );
    }
    await knex(table).insert(rows);
    return rows.length;
  }

  async function countHistoryAsync(table: HistoryTable, deviceId: number): Promise<number> {
    const column = table === "output_data" ? "output_id" : "sensor_id";
    const result = await knex(table).where(column, deviceId).count<{ count: string }[]>("*");
    return Number(result[0]!.count);
  }

  async function getQueueEntryAsync(
    table: HistoryTable,
    deviceId: number,
  ): Promise<HistoryPurgeEntry | undefined> {
    const queue = await sprootDB.historyPurge.getQueueAsync();
    return queue.find((entry) => entry.historyTable === table && entry.deviceId === deviceId);
  }

  async function drainQueueAsync(service: HistoryPurgeService, maxRuns = 50): Promise<number> {
    for (let run = 1; run <= maxRuns; run++) {
      await service.purgeAsync();
      if ((await sprootDB.historyPurge.getQueueAsync()).length === 0) {
        return run;
      }
    }
    assert.fail(`Queue was not empty after ${maxRuns} runs`);
  }

  describe("deleting a device", () => {
    it("deletes an output without its history and queues the history for purging", async () => {
      const outputId = await insertOutputAsync();
      const inserted = await insertHistoryAsync("output_data", outputId, 3);

      await knex("outputs").where("id", outputId).delete();

      assert.equal(await countHistoryAsync("output_data", outputId), inserted);
      assert.exists(await getQueueEntryAsync("output_data", outputId));
    });

    it("deletes a sensor without its history and queues the history for purging", async () => {
      const sensorId = await insertSensorAsync();
      const inserted = await insertHistoryAsync("sensor_data", sensorId, 3);

      await knex("sensors").where("id", sensorId).delete();

      assert.equal(await countHistoryAsync("sensor_data", sensorId), inserted);
      assert.exists(await getQueueEntryAsync("sensor_data", sensorId));
    });

    it("queues the outputs and sensors removed by deleting their subcontroller", async () => {
      const subcontrollerId = await insertSubcontrollerAsync();
      const outputId = await insertOutputAsync(subcontrollerId);
      const sensorId = await insertSensorAsync(subcontrollerId);
      await insertHistoryAsync("output_data", outputId, 1);
      await insertHistoryAsync("sensor_data", sensorId, 1);

      await knex("subcontrollers").where("id", subcontrollerId).delete();

      assert.lengthOf(await knex("outputs").where("id", outputId), 0);
      assert.lengthOf(await knex("sensors").where("id", sensorId), 0);
      assert.exists(await getQueueEntryAsync("output_data", outputId));
      assert.exists(await getQueueEntryAsync("sensor_data", sensorId));
    });

    it("does not queue anything when no device is deleted", async () => {
      const before = (await sprootDB.historyPurge.getQueueAsync()).length;

      await knex("outputs").where("id", -1).delete();

      assert.lengthOf(await sprootDB.historyPurge.getQueueAsync(), before);
    });
  });

  describe("HistoryPurgeRepository", () => {
    it("deletes history one window at a time, starting from the oldest row", async () => {
      const outputId = await insertOutputAsync();
      await insertHistoryAsync("output_data", outputId, 3);
      await knex("outputs").where("id", outputId).delete();
      const entry = (await getQueueEntryAsync("output_data", outputId))!;

      const oldestBefore = await knex("output_data")
        .where("output_id", outputId)
        .min<{ min: Date }>("logTime")
        .first();
      const deleted = await sprootDB.historyPurge.deleteOldestHistoryAsync(entry, 1);
      const oldestAfter = await knex("output_data")
        .where("output_id", outputId)
        .min<{ min: Date }>("logTime")
        .first();

      assert.equal(deleted, 24);
      assert.equal(await countHistoryAsync("output_data", outputId), 48);
      assert.equal(oldestAfter!.min.getTime() - oldestBefore!.min.getTime(), DAY_MS);
    });

    it("deletes nothing when the device has no history left", async () => {
      const outputId = await insertOutputAsync();
      await knex("outputs").where("id", outputId).delete();
      const entry = (await getQueueEntryAsync("output_data", outputId))!;

      assert.equal(await sprootDB.historyPurge.deleteOldestHistoryAsync(entry, 1), 0);
    });

    it("leaves other devices' history alone", async () => {
      const keptOutputId = await insertOutputAsync();
      const keptRows = await insertHistoryAsync("output_data", keptOutputId, 1);
      const deletedOutputId = await insertOutputAsync();
      await insertHistoryAsync("output_data", deletedOutputId, 1);
      await knex("outputs").where("id", deletedOutputId).delete();
      const entry = (await getQueueEntryAsync("output_data", deletedOutputId))!;

      await sprootDB.historyPurge.deleteOldestHistoryAsync(entry, 30);

      assert.equal(await countHistoryAsync("output_data", deletedOutputId), 0);
      assert.equal(await countHistoryAsync("output_data", keptOutputId), keptRows);
    });

    it("keeps the queue entry while history remains", async () => {
      const sensorId = await insertSensorAsync();
      await insertHistoryAsync("sensor_data", sensorId, 1);
      await knex("sensors").where("id", sensorId).delete();
      const entry = (await getQueueEntryAsync("sensor_data", sensorId))!;

      assert.isFalse(await sprootDB.historyPurge.removeIfPurgedAsync(entry, 0));
      assert.exists(await getQueueEntryAsync("sensor_data", sensorId));
    });

    it("keeps the queue entry until the grace period has passed", async () => {
      const sensorId = await insertSensorAsync();
      await knex("sensors").where("id", sensorId).delete();
      const entry = (await getQueueEntryAsync("sensor_data", sensorId))!;

      assert.isFalse(await sprootDB.historyPurge.removeIfPurgedAsync(entry, 3600));
      assert.exists(await getQueueEntryAsync("sensor_data", sensorId));

      assert.isTrue(await sprootDB.historyPurge.removeIfPurgedAsync(entry, 0));
      assert.notExists(await getQueueEntryAsync("sensor_data", sensorId));
    });

    it("rejects an unknown history table", async () => {
      const entry = {
        historyTable: "users",
        deviceId: 1,
        queuedAt: new Date(),
      } as unknown as HistoryPurgeEntry;

      try {
        await sprootDB.historyPurge.deleteOldestHistoryAsync(entry, 1);
        assert.fail("Expected an error");
      } catch (err) {
        assert.equal((err as Error).message, "Invalid history table: users");
      }
    });
  });

  describe("HistoryPurgeService", () => {
    it("purges queued history over several runs and then empties the queue", async () => {
      const outputCountBefore = await countHistoryAsync("output_data", 1);
      const sensorCountBefore = await countHistoryAsync("sensor_data", 1);
      const outputId = await insertOutputAsync();
      const sensorId = await insertSensorAsync();
      await insertHistoryAsync("output_data", outputId, 3);
      await insertHistoryAsync("sensor_data", sensorId, 3);
      await knex("outputs").where("id", outputId).delete();
      await knex("sensors").where("id", sensorId).delete();
      const service = new HistoryPurgeService(sprootDB.historyPurge, silentLogger, {
        windowDays: 1,
        maxBatchesPerRun: 2,
        graceSeconds: 0,
      });

      const runs = await drainQueueAsync(service);

      assert.isAbove(runs, 1);
      assert.equal(await countHistoryAsync("output_data", outputId), 0);
      assert.equal(await countHistoryAsync("sensor_data", sensorId), 0);
      assert.equal(await countHistoryAsync("output_data", 1), outputCountBefore);
      assert.equal(await countHistoryAsync("sensor_data", 1), sensorCountBefore);
    });

    it("purges a reading written after the delete before removing the entry", async () => {
      const outputId = await insertOutputAsync();
      await insertHistoryAsync("output_data", outputId, 1);
      await knex("outputs").where("id", outputId).delete();
      const service = new HistoryPurgeService(sprootDB.historyPurge, silentLogger, {
        maxBatchesPerRun: 100,
        graceSeconds: 3600,
      });

      await service.purgeAsync();
      await knex("output_data").insert({
        output_id: outputId,
        value: 0,
        controlMode: "automatic",
        logTime: new Date(),
      });
      await service.purgeAsync();

      assert.equal(await countHistoryAsync("output_data", outputId), 0);
      assert.exists(await getQueueEntryAsync("output_data", outputId));
    });
  });
});
