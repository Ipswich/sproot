import { assert } from "chai";
import { Knex } from "knex";
import request from "supertest";
import { refreshContinuousAggregateAsync } from "../database/ContinuousAggregateUtilities";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { app, server } from "./setup";

const SENSOR_ID = 1_900_000_001;
const OUTPUT_ID = 1_900_000_001;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const VIEWS = ["sensor_data_5m", "sensor_data_1h", "output_data_5m", "output_data_1h"];
const UNITS: Record<string, string> = { temperature: "°C", humidity: "%rH", pressure: "hPa" };
const METRICS = Object.keys(UNITS);
const HOUR_START = Math.floor((Date.now() - 2 * DAY_MS) / DAY_MS) * DAY_MS;

describe("History queries", function () {
  this.timeout(30000);
  let knex: Knex;

  before(async () => {
    knex = app.get(DI_KEYS.KnexConnection);
    await knex("sensors").insert({
      id: SENSOR_ID,
      name: "History",
      model: "BME280",
      address: "0x01",
      color: "#82c91e",
    });
    await knex("outputs").insert({
      id: OUTPUT_ID,
      name: "History",
      model: "PCA9685",
      address: "0x7f",
      pin: "15",
      color: "#82c91e",
      isPwm: true,
      isInvertedPwm: false,
      automationTimeout: 1,
    });
    const minutes = Array.from({ length: 60 }, (_, minute) => minute);
    await knex("sensor_data").insert(
      minutes.flatMap((minute) =>
        METRICS.map((metric) => ({
          sensor_id: SENSOR_ID,
          metric,
          units: UNITS[metric],
          data: minute + 1,
          logTime: new Date(HOUR_START + minute * MINUTE_MS),
        })),
      ),
    );
    await knex("output_data").insert(
      minutes.map((minute) => ({
        output_id: OUTPUT_ID,
        value: minute + 1,
        controlMode: "manual",
        logTime: new Date(HOUR_START + minute * MINUTE_MS),
      })),
    );
    for (const view of VIEWS) {
      await refreshContinuousAggregateAsync(knex, view);
    }
  });

  after(async () => {
    await knex("sensor_data").where("sensor_id", SENSOR_ID).delete();
    await knex("output_data").where("output_id", OUTPUT_ID).delete();
    await knex("sensors").where("id", SENSOR_ID).delete();
    await knex("outputs").where("id", OUTPUT_ID).delete();
    for (const view of VIEWS) {
      await refreshContinuousAggregateAsync(knex, view);
    }
  });

  const get = (kind: "sensors" | "outputs", query: Record<string, unknown>) =>
    request(server)
      .get(`/api/v2/${kind}/${kind === "sensors" ? SENSOR_ID : OUTPUT_ID}/data`)
      .query({
        "timeRange.start": new Date(HOUR_START).toISOString(),
        "timeRange.end": new Date(HOUR_START + 60 * MINUTE_MS - 1).toISOString(),
        ...query,
      });

  const TEMPERATURE = { readingTypes: "temperature" };

  for (const downsample of ["5m", "5 minutes"]) {
    describe(`with downsample "${downsample}"`, () => {
      for (const query of [
        {},
        { limit: 1 },
        { limit: 4 },
        { readingTypes: ["temperature", "humidity"] },
      ]) {
        it(`rejects several reading types: ${JSON.stringify(query)}`, async () => {
          const response = await get("sensors", { downsample, ...query }).expect(400);

          assert.deepEqual(response.body["error"]["details"], [
            "readingTypes must select a single reading type",
          ]);
        });
      }

      for (const [kind, query] of [
        ["sensors", TEMPERATURE],
        ["outputs", {}],
      ] as const) {
        it(`${kind}: returns every bucket across pages`, async () => {
          const received: number[] = [];
          let cursor: string | undefined;
          do {
            const response = await get(kind, {
              ...query,
              downsample,
              limit: 5,
              aggregates: "max",
              ...(cursor ? { cursor } : {}),
            }).expect(200);
            const content = response.body["content"];
            received.push(...content.data.statistics.max);
            cursor = content.nextCursor;
          } while (cursor);

          assert.deepEqual(received, [60, 55, 50, 45, 40, 35, 30, 25, 20, 15, 10, 5]);
        });
      }
    });
  }

  for (const kind of ["sensors", "outputs"] as const) {
    describe(kind, () => {
      for (const downsample of ["1h", "60 minutes"]) {
        for (const [percentile, expected] of [
          [0.95, 57],
          [undefined, 30],
        ] as const) {
          it(`returns percentile ${percentile ?? "0.5 by default"} for "${downsample}"`, async () => {
            const response = await get(kind, {
              downsample,
              aggregates: "percentile",
              ...(percentile ? { percentile } : {}),
              ...(kind === "sensors" ? TEMPERATURE : {}),
            }).expect(200);

            const [value] = response.body["content"].data.statistics.percentile;
            assert.closeTo(value, expected, 1.5);
          });
        }
      }

      for (const downsample of ["5m", "15 minutes"]) {
        for (const [start, end] of [
          ["2024", "2025"],
          ["2024-01", "2024-02"],
          ["Mon Jan 01 2024 00:00:00 GMT+0100 (CET)", "2024-02-01"],
          ["0000-01-01T00:00:00Z", "9999-12-31T23:59:59Z"],
        ]) {
          it(`accepts ${start} to ${end} for "${downsample}"`, async () => {
            await get(kind, {
              "timeRange.start": start,
              "timeRange.end": end,
              downsample,
              ...(kind === "sensors" ? TEMPERATURE : {}),
            }).expect(200);
          });
        }

        it(`reads times without an offset in the server's zone for "${downsample}"`, async () => {
          const toLocalText = (time: number) => {
            const date = new Date(time);
            return new Date(time - date.getTimezoneOffset() * MINUTE_MS).toISOString().slice(0, -1);
          };

          const response = await get(kind, {
            "timeRange.start": toLocalText(HOUR_START),
            "timeRange.end": toLocalText(HOUR_START + 15 * MINUTE_MS - 1),
            downsample,
            aggregates: "max",
            ...(kind === "sensors" ? TEMPERATURE : {}),
          }).expect(200);

          assert.equal(response.body["content"].data.statistics.max[0], 15);
        });
      }

      for (const downsample of ["0 minutes", "-5 minutes", "nope", "1 month 1 day"]) {
        for (const metric of kind === "outputs" ? ["value", "watts"] : [undefined]) {
          it(`rejects "${downsample}" for an empty range${metric ? ` of ${metric}` : ""}`, async () => {
            const response = await get(kind, {
              "timeRange.start": "2001-01-01T00:00:00Z",
              "timeRange.end": "2001-01-02T00:00:00Z",
              downsample,
              ...(metric ? { metric } : {}),
            }).expect(400);

            assert.deepEqual(response.body["error"]["details"], [
              "downsample must be a valid, positive interval",
            ]);
          });
        }
      }
    });
  }
});
