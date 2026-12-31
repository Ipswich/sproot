import { assert } from "chai";
import { Knex } from "knex";
import { refreshContinuousAggregateAsync } from "../database/ContinuousAggregateUtilities";
import { OutputsRepository } from "../database/repositories/outputs/OutputsRepository";
import { SensorsRepository } from "../database/repositories/sensors/SensorsRepository";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { app } from "./setup";

const DEVICE_ID = 1_900_000_002;
const OTHER_DEVICE_ID = 1_900_000_003;
const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;
const DAY_MS = DAY_MINUTES * MINUTE_MS;
const START = Math.floor(Date.now() / DAY_MS - 2) * DAY_MS;
const UNITS: Record<string, string> = { temperature: "°C", humidity: "%rH" };
const VIEW_SUFFIXES: Record<number, string> = { 5: "5m", 60: "1h", [DAY_MINUTES]: "1d" };

const at = (minutes: number) => new Date(START + minutes * MINUTE_MS);

describe("Bucketed history", function () {
  this.timeout(30000);
  let knex: Knex;

  before(async () => {
    knex = app.get(DI_KEYS.KnexConnection);
    await knex("sensors").insert({
      id: DEVICE_ID,
      name: "Bucketed history",
      model: "BME280",
      address: "0x02",
      color: "#82c91e",
    });
    await knex("outputs").insert({
      id: DEVICE_ID,
      name: "Bucketed history",
      model: "PCA9685",
      address: "0x7e",
      pin: "15",
      color: "#82c91e",
      isPwm: true,
      isInvertedPwm: false,
      automationTimeout: 1,
    });
  });

  after(async () => {
    await knex("sensors").where("id", DEVICE_ID).delete();
    await knex("outputs").where("id", DEVICE_ID).delete();
  });

  describe("SensorsRepository.getBucketedSensorReadingsAsync", () => {
    const addAsync = (
      minutes: number,
      data: number,
      { metric = "temperature", sensorId = DEVICE_ID } = {},
    ) =>
      knex("sensor_data").insert({
        sensor_id: sensorId,
        metric,
        units: UNITS[metric],
        data,
        logTime: at(minutes),
      });
    const refreshAsync = (bucketMinutes = 5) =>
      refreshContinuousAggregateAsync(knex, `sensor_data_${VIEW_SUFFIXES[bucketMinutes]}`);
    const getAsync = (since: number, minutes: number, bucketMinutes = 5) =>
      new SensorsRepository(knex).getBucketedSensorReadingsAsync(
        { id: DEVICE_ID },
        at(since),
        minutes,
        bucketMinutes,
        true,
      );
    const reading = (minutes: number, data: string, metric = "temperature") => ({
      logTime: at(minutes).toISOString(),
      metric,
      data,
      units: UNITS[metric],
    });

    afterEach(async () => {
      await knex("sensor_data").whereIn("sensor_id", [DEVICE_ID, OTHER_DEVICE_ID]).delete();
      for (const bucketMinutes of Object.keys(VIEW_SUFFIXES)) {
        await refreshAsync(Number(bucketMinutes));
      }
    });

    for (const bucketMinutes of [5, 60, DAY_MINUTES]) {
      it(`returns the last reading of each ${bucketMinutes} minute bucket`, async () => {
        await addAsync(bucketMinutes * 0.2, 10);
        await addAsync(bucketMinutes * 0.8, 30);
        await addAsync(bucketMinutes * 1.2, 11);
        await addAsync(bucketMinutes * 1.8, 31);
        await refreshAsync(bucketMinutes);

        assert.deepEqual(await getAsync(bucketMinutes * 2, bucketMinutes * 3, bucketMinutes), [
          reading(0, "30.0000000"),
          reading(bucketMinutes, "31.0000000"),
        ]);
      });
    }

    it("orders by time and then by metric", async () => {
      for (const minutes of [6, 1]) {
        await addAsync(minutes, 20, { metric: "temperature" });
        await addAsync(minutes, 50, { metric: "humidity" });
      }
      await refreshAsync();

      assert.deepEqual(await getAsync(60, 90), [
        reading(0, "50.0000000", "humidity"),
        reading(0, "20.0000000"),
        reading(5, "50.0000000", "humidity"),
        reading(5, "20.0000000"),
      ]);
    });

    it("returns the average when the last reading has been deleted", async () => {
      await addAsync(1, 10);
      await addAsync(4, 30);
      await refreshAsync();
      await knex("sensor_data").where("sensor_id", DEVICE_ID).delete();

      assert.deepEqual(await getAsync(60, 90), [reading(0, "20.0000000")]);
    });

    it("reads only the most recent bucket from readings that are not summarized yet", async () => {
      await addAsync(51, 1);
      await addAsync(56, 2);
      await addAsync(58, 3);
      await addAsync(58, 40, { metric: "humidity" });

      assert.deepEqual(await getAsync(60, 90), [
        reading(55, "40.0000000", "humidity"),
        reading(55, "3.0000000"),
      ]);
    });

    it("replaces a summarized bucket with a newer reading", async () => {
      await addAsync(56, 2);
      await refreshAsync();
      await addAsync(58, 3);

      assert.deepEqual(await getAsync(60, 90), [reading(55, "3.0000000")]);
    });

    it("leaves out other sensors and the bucket at the start of the lookback", async () => {
      await addAsync(1, 1);
      await addAsync(6, 2);
      await addAsync(6, 9, { sensorId: OTHER_DEVICE_ID });
      await addAsync(58, 9, { sensorId: OTHER_DEVICE_ID });
      await refreshAsync();

      assert.deepEqual(await getAsync(60, 60), [reading(5, "2.0000000")]);
    });

    it("returns every reading for a bucket size without a summary", async () => {
      await addAsync(1, 1);
      await addAsync(2, 2);

      assert.deepEqual(await getAsync(60, 90, 7), [
        reading(1, "1.0000000"),
        reading(2, "2.0000000"),
      ]);
    });
  });

  describe("OutputsRepository.getBucketedOutputStatesAsync", () => {
    const addAsync = (
      minutes: number,
      value: number,
      { controlMode = "automatic", outputId = DEVICE_ID } = {},
    ) =>
      knex("output_data").insert({
        output_id: outputId,
        value,
        controlMode,
        logTime: at(minutes),
      });
    const refreshAsync = (bucketMinutes = 5) =>
      refreshContinuousAggregateAsync(knex, `output_data_${VIEW_SUFFIXES[bucketMinutes]}`);
    const getAsync = (since: number, minutes: number, bucketMinutes = 5) =>
      new OutputsRepository(knex).getBucketedOutputStatesAsync(
        { id: DEVICE_ID },
        at(since),
        minutes,
        bucketMinutes,
        true,
      );
    const state = (minutes: number, value: number, controlMode = "automatic") => ({
      logTime: at(minutes).toISOString(),
      value,
      controlMode,
    });

    afterEach(async () => {
      await knex("output_data").whereIn("output_id", [DEVICE_ID, OTHER_DEVICE_ID]).delete();
      for (const bucketMinutes of Object.keys(VIEW_SUFFIXES)) {
        await refreshAsync(Number(bucketMinutes));
      }
    });

    for (const bucketMinutes of [5, 60, DAY_MINUTES]) {
      it(`returns the last state of each ${bucketMinutes} minute bucket`, async () => {
        await addAsync(bucketMinutes * 0.2, 10);
        await addAsync(bucketMinutes * 0.8, 30, { controlMode: "manual" });
        await addAsync(bucketMinutes * 1.2, 11, { controlMode: "manual" });
        await addAsync(bucketMinutes * 1.8, 31);
        await refreshAsync(bucketMinutes);

        assert.deepEqual<unknown>(
          await getAsync(bucketMinutes * 2, bucketMinutes * 3, bucketMinutes),
          [state(0, 30, "manual"), state(bucketMinutes, 31)],
        );
      });
    }

    it("reads only the most recent bucket from states that are not summarized yet", async () => {
      await addAsync(51, 1);
      await addAsync(56, 2);
      await addAsync(58, 3);

      assert.deepEqual<unknown>(await getAsync(60, 90), [state(55, 3)]);
    });

    it("replaces a summarized bucket with a newer state", async () => {
      await addAsync(56, 2);
      await refreshAsync();
      await addAsync(58, 3, { controlMode: "manual" });

      assert.deepEqual<unknown>(await getAsync(60, 90), [state(55, 3, "manual")]);
    });

    it("leaves out other outputs and the bucket at the start of the lookback", async () => {
      await addAsync(1, 1);
      await addAsync(6, 2);
      await addAsync(6, 9, { outputId: OTHER_DEVICE_ID });
      await addAsync(58, 9, { outputId: OTHER_DEVICE_ID });
      await refreshAsync();

      assert.deepEqual<unknown>(await getAsync(60, 60), [state(5, 2)]);
    });

    it("returns every state for a bucket size without a summary", async () => {
      await addAsync(1, 1);
      await addAsync(2, 2);

      assert.deepEqual<unknown>(await getAsync(60, 90, 7), [state(1, 1), state(2, 2)]);
    });
  });
});
