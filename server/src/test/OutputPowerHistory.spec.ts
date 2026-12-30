import { assert } from "chai";
import { Knex } from "knex";
import { app } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { OutputsRepository } from "../database/repositories/outputs/OutputsRepository";
import { refreshContinuousAggregateAsync } from "../database/ContinuousAggregateUtilities";

const OUTPUT_ID = 2_000_000_000;
const VIEWS = ["output_power_5m", "output_power_1d"];

describe("Output power history", function () {
  this.timeout(20000);
  let knex: Knex;

  before(() => {
    knex = app.get(DI_KEYS.KnexConnection);
  });

  afterEach(async () => {
    await knex("output_data").where("output_id", OUTPUT_ID).delete();
    for (const view of VIEWS) {
      await refreshContinuousAggregateAsync(knex, view);
    }
  });

  const addRowAsync = (watts: number | null) =>
    knex("output_data").insert({
      output_id: OUTPUT_ID,
      value: 100,
      controlMode: "manual",
      logTime: new Date(Date.now() - 3 * 24 * 60 * 60_000),
      watts,
    });

  for (const view of VIEWS) {
    it(`finds power that is only in ${view}`, async () => {
      await addRowAsync(0);
      await refreshContinuousAggregateAsync(knex, view);

      assert.isTrue(await new OutputsRepository(knex).hasPowerHistoryAsync(OUTPUT_ID));
    });
  }

  it("finds none for an output that has only recorded its value", async () => {
    await addRowAsync(null);
    for (const view of VIEWS) {
      await refreshContinuousAggregateAsync(knex, view);
    }

    assert.isFalse(await new OutputsRepository(knex).hasPowerHistoryAsync(OUTPUT_ID));
  });
});
