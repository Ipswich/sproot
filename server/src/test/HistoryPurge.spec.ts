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
    async function queueDeletedOutputAsync(days: number): Promise<HistoryPurgeEntry> {
      const outputId = await insertOutputAsync();
      if (days > 0) {
        await insertHistoryAsync("output_data", outputId, days);
      }
      await knex("outputs").where("id", outputId).delete();
      return (await getQueueEntryAsync("output_data", outputId))!;
    }

    async function getOldestAsync(outputId: number): Promise<Date> {
      const row = await knex("output_data")
        .where("output_id", outputId)
        .min<{ min: Date }>("logTime")
        .first();
      return row!.min;
    }

    it("queues a new entry with no progress", async () => {
      const entry = await queueDeletedOutputAsync(1);

      assert.isNull(entry.purgedBefore);
    });

    it("starts at the oldest row, deletes one window and saves the progress", async () => {
      const entry = await queueDeletedOutputAsync(3);
      const oldest = await getOldestAsync(entry.deviceId);

      const result = await sprootDB.historyPurge.deleteNextWindowAsync(entry, 1);

      assert.equal(result.deletedRows, 24);
      assert.isFalse(result.reachedPresent);
      assert.equal(result.entry.purgedBefore!.getTime(), oldest.getTime() + DAY_MS);
      assert.equal(await countHistoryAsync("output_data", entry.deviceId), 48);
      const saved = await getQueueEntryAsync("output_data", entry.deviceId);
      assert.equal(saved!.purgedBefore!.getTime(), oldest.getTime() + DAY_MS);
    });

    it("continues from the saved progress without looking for older rows", async () => {
      const entry = await queueDeletedOutputAsync(3);
      const oldest = await getOldestAsync(entry.deviceId);
      const first = await sprootDB.historyPurge.deleteNextWindowAsync(entry, 1);
      await knex("output_data").insert({
        output_id: entry.deviceId,
        value: 1,
        controlMode: "manual",
        logTime: new Date(oldest.getTime() - DAY_MS),
      });

      const second = await sprootDB.historyPurge.deleteNextWindowAsync(first.entry, 1);

      assert.equal(second.deletedRows, 24);
      assert.equal(second.entry.purgedBefore!.getTime(), oldest.getTime() + 2 * DAY_MS);
      assert.equal(await countHistoryAsync("output_data", entry.deviceId), 25);
    });

    it("reports reaching the present once the window passes the current time", async () => {
      const entry = await queueDeletedOutputAsync(1);

      const result = await sprootDB.historyPurge.deleteNextWindowAsync(entry, 2);

      assert.equal(result.deletedRows, 24);
      assert.isTrue(result.reachedPresent);
      assert.equal(await countHistoryAsync("output_data", entry.deviceId), 0);
    });

    it("does nothing once the saved progress is past the current time", async () => {
      const entry = await queueDeletedOutputAsync(1);
      const done = await sprootDB.historyPurge.deleteNextWindowAsync(entry, 2);

      const again = await sprootDB.historyPurge.deleteNextWindowAsync(done.entry, 2);

      assert.equal(again.deletedRows, 0);
      assert.isTrue(again.reachedPresent);
      assert.equal(again.entry.purgedBefore!.getTime(), done.entry.purgedBefore!.getTime());
    });

    it("reaches the present at once when the device has no history", async () => {
      const entry = await queueDeletedOutputAsync(0);

      const result = await sprootDB.historyPurge.deleteNextWindowAsync(entry, 1);

      assert.equal(result.deletedRows, 0);
      assert.isTrue(result.reachedPresent);
      assert.isNotNull(result.entry.purgedBefore);
    });

    it("leaves other devices' history alone", async () => {
      const keptOutputId = await insertOutputAsync();
      const keptRows = await insertHistoryAsync("output_data", keptOutputId, 1);
      const entry = await queueDeletedOutputAsync(1);

      await sprootDB.historyPurge.deleteNextWindowAsync(entry, 30);

      assert.equal(await countHistoryAsync("output_data", entry.deviceId), 0);
      assert.equal(await countHistoryAsync("output_data", keptOutputId), keptRows);
    });

    it("keeps the entry and restarts its progress while history remains", async () => {
      const entry = await queueDeletedOutputAsync(3);
      const result = await sprootDB.historyPurge.deleteNextWindowAsync(entry, 1);

      assert.isFalse(await sprootDB.historyPurge.removeIfPurgedAsync(result.entry, 0));

      const saved = await getQueueEntryAsync("output_data", entry.deviceId);
      assert.exists(saved);
      assert.isNull(saved!.purgedBefore);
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
        purgedBefore: null,
      } as unknown as HistoryPurgeEntry;

      try {
        await sprootDB.historyPurge.deleteNextWindowAsync(entry, 1);
        assert.fail("Expected an error");
      } catch (err) {
        assert.equal((err as Error).message, "Invalid history table: users");
      }
    });
  });

  describe("HistoryPurgeService", () => {
    // Devices deleted by other tests are queued too, and would take runs of their own to purge.
    beforeEach(async () => {
      await knex("history_purge_queue").delete();
    });

    it("purges queued history over several runs and then empties the queue", async () => {
      const keptOutputId = await insertOutputAsync();
      const keptSensorId = await insertSensorAsync();
      const keptOutputCount = await insertHistoryAsync("output_data", keptOutputId, 3);
      const keptSensorCount = await insertHistoryAsync("sensor_data", keptSensorId, 3);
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
        pauseMilliseconds: 0,
      });

      const runs = await drainQueueAsync(service);

      assert.isAbove(runs, 1);
      assert.equal(await countHistoryAsync("output_data", outputId), 0);
      assert.equal(await countHistoryAsync("sensor_data", sensorId), 0);
      assert.equal(await countHistoryAsync("output_data", keptOutputId), keptOutputCount);
      assert.equal(await countHistoryAsync("sensor_data", keptSensorId), keptSensorCount);

      await knex("outputs").where("id", keptOutputId).delete();
      await knex("sensors").where("id", keptSensorId).delete();
      await drainQueueAsync(service);
    });

    it("finds a reading written after the delete and purges it on the next run", async () => {
      const outputId = await insertOutputAsync();
      await insertHistoryAsync("output_data", outputId, 1);
      await knex("outputs").where("id", outputId).delete();
      const service = new HistoryPurgeService(sprootDB.historyPurge, silentLogger, {
        maxBatchesPerRun: 100,
        graceSeconds: 3600,
        pauseMilliseconds: 0,
      });

      await service.purgeAsync();
      await knex("output_data").insert({
        output_id: outputId,
        value: 0,
        controlMode: "automatic",
        logTime: new Date(),
      });
      await service.purgeAsync();
      assert.equal(await countHistoryAsync("output_data", outputId), 1);
      assert.isNull((await getQueueEntryAsync("output_data", outputId))!.purgedBefore);
      await service.purgeAsync();

      assert.equal(await countHistoryAsync("output_data", outputId), 0);
      assert.exists(await getQueueEntryAsync("output_data", outputId));
    });
  });
});
