import { assert } from "chai";
import createKnex, { Knex } from "knex";
import { getKnexConfigForEnvironment } from "../knexfile";
import { JournalsRepository } from "../database/repositories/journals/JournalsRepository";
import { OutputsRepository } from "../database/repositories/outputs/OutputsRepository";
import { SensorsRepository } from "../database/repositories/sensors/SensorsRepository";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { app } from "./setup";

const DEVICE_ID = 1_900_000_005;
const TIME = new Date("2026-03-04T05:06:07.089Z");

describe("Database values", () => {
  let knex: Knex;

  before(async () => {
    knex = app.get(DI_KEYS.KnexConnection);
    await knex("sensors").insert({
      id: DEVICE_ID,
      name: "Database values",
      model: "CAPACITIVE_MOISTURE_SENSOR",
      address: "0x48",
      color: "#82c91e",
      lowCalibrationPoint: 1.2345678,
      highCalibrationPoint: 99999.1234567,
    });
    await knex("outputs").insert({
      id: DEVICE_ID,
      name: "Database values",
      model: "PCA9685",
      address: "0x7d",
      pin: "15",
      color: "#82c91e",
      isPwm: true,
      isInvertedPwm: false,
      automationTimeout: 1,
    });
  });

  after(async () => {
    await knex("sensor_data").where("sensor_id", DEVICE_ID).delete();
    await knex("sensors").where("id", DEVICE_ID).delete();
    await knex("outputs").where("id", DEVICE_ID).delete();
  });

  it("reads decimals as numbers, with every digit, and keeps null", async () => {
    const sensors = new SensorsRepository(knex);
    const [sensor] = await sensors.getByIdAsync(DEVICE_ID);
    assert.strictEqual(sensor!.lowCalibrationPoint, 1.2345678);
    assert.strictEqual(sensor!.highCalibrationPoint, 99999.1234567);

    await sensors.updateSensorCalibrationAsync(DEVICE_ID, null, -0.0000001);
    const [updated] = await sensors.getByIdAsync(DEVICE_ID);
    assert.isNull(updated!.lowCalibrationPoint);
    assert.strictEqual(updated!.highCalibrationPoint, -0.0000001);
  });

  it("returns sensors and outputs without the columns only the database uses", async () => {
    const [sensor] = await new SensorsRepository(knex).getByIdAsync(DEVICE_ID);
    assert.sameMembers(Object.keys(sensor!), [
      "id",
      "name",
      "model",
      "subcontrollerId",
      "address",
      "color",
      "pin",
      "deviceZoneId",
      "lowCalibrationPoint",
      "highCalibrationPoint",
    ]);
    const [output] = await new OutputsRepository(knex).getByIdAsync(DEVICE_ID);
    assert.sameMembers(Object.keys(output!), [
      "id",
      "model",
      "subcontrollerId",
      "address",
      "name",
      "pin",
      "deviceZoneId",
      "parentOutputId",
      "isPwm",
      "isInvertedPwm",
      "color",
      "automationTimeout",
      "failsafeValue",
    ]);
  });

  describe("when the database session is not in UTC", () => {
    let localKnex: Knex;

    before(async () => {
      const config = getKnexConfigForEnvironment("test")!;
      localKnex = createKnex({
        ...config,
        connection: {
          ...(config.connection as Knex.PgConnectionConfig),
          options: "-c TimeZone=America/Los_Angeles",
        },
        pool: { min: 0, max: 1 },
      });
      const session = await localKnex.raw<{ rows: unknown[] }>("SHOW TimeZone");
      assert.deepEqual(session.rows, [{ TimeZone: "America/Los_Angeles" }]);
    });

    after(async () => {
      await localKnex.destroy();
    });

    it("saves and reads the times of journals and entries unchanged", async () => {
      const journals = new JournalsRepository(localKnex);
      const journalId = await journals.addAsync("Database values", null, null, null, TIME);
      try {
        const [journal] = await journals.getByIdAsync(journalId);
        assert.deepInclude(journal, { createdAt: TIME, editedAt: TIME, archivedAt: null });

        const later = new Date(TIME.getTime() + 1);
        await journals.updateAsync({
          ...journal!,
          archived: true,
          editedAt: later,
          archivedAt: later,
        });
        const [archived] = await new JournalsRepository(knex).getByIdAsync(journalId);
        assert.deepInclude(archived, { createdAt: TIME, editedAt: later, archivedAt: later });

        const entryId = await journals.entries.addEntryAsync(journalId, null, "Watered", TIME);
        const [entry] = await journals.entries.getEntryAsync(entryId);
        assert.deepInclude(entry, { createdAt: TIME, editedAt: TIME });
        await journals.entries.updateEntryAsync({ ...entry!, content: "Fed", editedAt: later });
        const [edited] = await new JournalsRepository(knex).entries.getEntryAsync(entryId);
        assert.deepInclude(edited, { createdAt: TIME, editedAt: later });
      } finally {
        await journals.deleteAsync(journalId);
      }
    });

    it("reads the times of sensor readings and output states unchanged", async () => {
      await knex("sensor_data").insert({
        sensor_id: DEVICE_ID,
        metric: "moisture",
        units: "%",
        data: 41.5,
        logTime: TIME,
      });
      await knex("outputs").where("id", DEVICE_ID).update({ lastStateUpdate: TIME });

      assert.deepEqual(
        await new SensorsRepository(localKnex).getSensorReadingsAsync(
          { id: DEVICE_ID },
          new Date(TIME.getTime() + 60_000),
          5,
        ),
        [{ metric: "moisture", units: "%", data: 41.5, logTime: TIME }],
      );
      const [state] = await new OutputsRepository(localKnex).getLastOutputStateAsync(DEVICE_ID);
      assert.deepEqual(state!.logTime, TIME);
    });
  });
});

describe("Database connection", () => {
  it("does not compile queries", async () => {
    const knex = app.get(DI_KEYS.KnexConnection) as Knex;
    const { rows } = await knex.raw("SHOW jit");
    assert.equal(rows[0].jit, "off");
  });
});
