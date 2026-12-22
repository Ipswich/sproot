import { assert } from "chai";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { Knex } from "knex";
import { app } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { SensorsRepository } from "../database/repositories/sensors/SensorsRepository";

const SENSOR_ID = 2_000_000_000;

describe("Sensor readings", () => {
  let knex: Knex;

  before(() => {
    knex = app.get(DI_KEYS.KnexConnection);
  });

  afterEach(async () => {
    await knex("sensor_data").where("sensor_id", SENSOR_ID).delete();
  });

  it("saves the readings it can, and throws when one cannot be saved", async () => {
    const sensor = {
      id: SENSOR_ID,
      lastReading: { [ReadingType.temperature]: "21.5", [ReadingType.humidity]: "not a number" },
      units: { [ReadingType.temperature]: "°C", [ReadingType.humidity]: "%rH" },
    } as Partial<ISensorBase> as ISensorBase;

    let thrown: unknown;
    try {
      await new SensorsRepository(knex).addSensorReadingAsync(sensor);
    } catch (error) {
      thrown = error;
    }

    assert.instanceOf(thrown, Error);
    assert.include(thrown.message, "1 of 2 failed");
    assert.instanceOf(thrown.cause, Error);
    const saved: { metric: string }[] = await knex("sensor_data")
      .select("metric")
      .where("sensor_id", SENSOR_ID);
    assert.deepEqual(saved, [{ metric: ReadingType.temperature }]);
  });

  it("skips readings that a failed read has cleared", async () => {
    const sensor = {
      id: SENSOR_ID,
      lastReading: { [ReadingType.temperature]: "21.5", [ReadingType.humidity]: undefined },
      units: { [ReadingType.temperature]: "°C", [ReadingType.humidity]: "%rH" },
    } as Partial<ISensorBase> as ISensorBase;

    await new SensorsRepository(knex).addSensorReadingAsync(sensor);

    const saved: { metric: string }[] = await knex("sensor_data")
      .select("metric")
      .where("sensor_id", SENSOR_ID);
    assert.deepEqual(saved, [{ metric: ReadingType.temperature }]);
  });
});
