import { assert } from "chai";
import { Knex } from "knex";
import request from "supertest";
import { refreshContinuousAggregateAsync } from "../database/ContinuousAggregateUtilities";
import { OutputsRepository } from "../database/repositories/outputs/OutputsRepository";
import { SensorsRepository } from "../database/repositories/sensors/SensorsRepository";
import {
  type HistoryPage,
  type OutputDataQueryRequest,
  VALID_AGGREGATES,
} from "../history/QueryTypes";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { app, server } from "./setup";

const DEVICE_ID = 1_900_000_002;
const LATE_DEVICE_ID = 1_900_000_003;
const MINUTE_MS = 60_000;
const VIEWS = ["sensor_data", "output_data", "output_power"].flatMap((table) => [
  `${table}_5m`,
  `${table}_1h`,
]);

/** Five days around a clock change, recorded from before they start until after they end. */
const PERIODS = [
  { timeZone: "America/Los_Angeles", change: "spring", firstDay: [2026, 2, 6] },
  { timeZone: "America/Los_Angeles", change: "autumn", firstDay: [2026, 9, 30] },
  { timeZone: "Atlantic/Azores", change: "autumn", firstDay: [2026, 9, 23] },
  { timeZone: "Australia/Lord_Howe", change: "spring", firstDay: [2026, 9, 2] },
  { timeZone: "Asia/Kolkata", change: "no", firstDay: [2026, 9, 27] },
] as const;
const DAYS = 5;
const RECORDED = [
  ["2026-03-05T00:00:00Z", "2026-03-13T00:00:00Z"],
  ["2026-10-01T00:00:00Z", "2026-11-06T00:00:00Z"],
] as const;

/** Hours hold from 1 to 6 rows, so an average that ignores their number is wrong. */
function createTimes(): Date[] {
  return RECORDED.flatMap(([start, end]) => {
    const times: Date[] = [];
    for (let hour = Date.parse(start), index = 0; hour < Date.parse(end); index++) {
      for (let row = 0; row <= index % 6; row++) {
        times.push(new Date(hour + row * 10 * MINUTE_MS));
      }
      hour += 60 * MINUTE_MS;
    }
    return times;
  });
}

const valueAt = (time: Date) => ((time.getTime() / (10 * MINUTE_MS)) * 37) % 101;

describe("Daily history", function () {
  this.timeout(60_000);
  const originalTimeZone = process.env["TZ"];
  const times = createTimes();
  let knex: Knex;

  const refreshAsync = async () => {
    for (const view of VIEWS) {
      for (const [start, end] of RECORDED) {
        await refreshContinuousAggregateAsync(knex, view, {
          windowStart: new Date(start),
          windowEnd: new Date(end),
        });
      }
    }
  };

  before(async () => {
    knex = app.get(DI_KEYS.KnexConnection);
    const devices = [
      { id: DEVICE_ID, name: "Daily", color: "#82c91e" },
      { id: LATE_DEVICE_ID, name: "Late", color: "#82c91e" },
    ];
    await knex("sensors").insert(
      devices.map((device, index) => ({ ...device, model: "BME280", address: `0x0${index + 2}` })),
    );
    await knex("outputs").insert(
      devices.map((device, index) => ({
        ...device,
        model: "PCA9685",
        address: "0x7e",
        pin: String(15 - index),
        isPwm: true,
        isInvertedPwm: false,
        automationTimeout: 1,
      })),
    );
    await knex.batchInsert(
      "sensor_data",
      times.map((logTime) => ({
        sensor_id: DEVICE_ID,
        metric: "temperature",
        units: "°C",
        data: valueAt(logTime),
        logTime,
      })),
    );
    await knex.batchInsert(
      "output_data",
      times.map((logTime) => ({
        output_id: DEVICE_ID,
        value: valueAt(logTime),
        controlMode: "manual",
        logTime,
        watts: valueAt(logTime),
        // Some rows of an hour have no voltage.
        volts: logTime.getMinutes() % 20 === 0 ? valueAt(logTime) : null,
      })),
    );
    await refreshAsync();
  });

  after(async () => {
    await knex("sensor_data").where("sensor_id", DEVICE_ID).delete();
    await knex("output_data").where("output_id", DEVICE_ID).delete();
    await knex("sensors").whereIn("id", [DEVICE_ID, LATE_DEVICE_ID]).delete();
    await knex("outputs").whereIn("id", [DEVICE_ID, LATE_DEVICE_ID]).delete();
    await refreshAsync();
  });

  afterEach(() => {
    if (originalTimeZone === undefined) {
      delete process.env["TZ"];
    } else {
      process.env["TZ"] = originalTimeZone;
    }
  });

  const summarize = (values: number[]) => {
    const sum = values.reduce((total, value) => total + value, 0);
    const avg = sum / values.length;
    const squares = values.reduce((total, value) => total + (value - avg) ** 2, 0);
    return {
      min: Math.min(...values),
      max: Math.max(...values),
      avg,
      count: values.length,
      sum,
      stddev: Math.sqrt(squares / (values.length - 1)),
      first: values[0]!,
      last: values.at(-1)!,
    };
  };

  const approximatePercentileAsync = async (values: number[]) => {
    const result = await knex.raw(
      "SELECT approx_percentile(0.9, percentile_agg(value::numeric)) AS percentile FROM unnest(?::numeric[]) value",
      [values],
    );
    return Number(result.rows[0].percentile);
  };

  for (const { timeZone, change, firstDay } of PERIODS) {
    describe(`in ${timeZone} (${change} clock change)`, () => {
      let dayStarts: Date[];
      let range: { start: string; end: string };

      beforeEach(() => {
        process.env["TZ"] = timeZone;
        const [year, month, day] = firstDay;
        dayStarts = Array.from(
          { length: DAYS + 1 },
          (_, index) => new Date(year, month, day + index),
        );
        range = {
          start: dayStarts[0]!.toISOString(),
          end: dayStarts[DAYS - 1]!.toISOString(),
        };
      });

      const valuesByDay = (isRecorded: (time: Date) => boolean = () => true) =>
        dayStarts
          .slice(0, DAYS)
          .map((start, index) =>
            times
              .filter((time) => time >= start && time < dayStarts[index + 1]! && isRecorded(time))
              .map(valueAt),
          )
          .reverse();

      const assertDaysAsync = async (page: HistoryPage) => {
        assert.deepEqual(
          page.xAxis.values,
          dayStarts
            .slice(0, DAYS)
            .reverse()
            .map((start) => start.toISOString()),
        );
        for (const [index, values] of valuesByDay().entries()) {
          const expected = {
            ...summarize(values),
            percentile: await approximatePercentileAsync(values),
          };
          for (const aggregate of VALID_AGGREGATES) {
            assert.closeTo(
              page.data!.statistics[aggregate]![index]!,
              expected[aggregate],
              1e-3,
              `${aggregate} of day ${index}`,
            );
          }
        }
      };

      const allAggregates = { aggregates: [...VALID_AGGREGATES], percentile: 0.9 };

      for (const downsample of ["1d", "1 day"]) {
        it(`gives every aggregate of sensor readings for "${downsample}"`, async () => {
          // The recorded data ends with the range, unlike the days of the summaries.
          const end = downsample === "1d" ? range.end : endOf(dayStarts);
          const page = await new SensorsRepository(knex).getDataAsync({
            id: DEVICE_ID,
            timeRange: { ...range, end },
            downsample,
            ...allAggregates,
          });
          assert.equal(page.data!.units, "°C");
          await assertDaysAsync(page);
        });

        it(`gives every aggregate of output states for "${downsample}"`, async () => {
          const end = downsample === "1d" ? range.end : endOf(dayStarts);
          const page = await new OutputsRepository(knex).getDataAsync({
            id: DEVICE_ID,
            timeRange: { ...range, end },
            downsample,
            ...allAggregates,
          });
          assert.include(page.data!, { name: "Daily", units: "%" });
          await assertDaysAsync(page);
        });

        it(`gives output power and energy for "${downsample}"`, async () => {
          const end = downsample === "1d" ? range.end : endOf(dayStarts);
          const getPowerAsync = (options: Partial<OutputDataQueryRequest>) =>
            new OutputsRepository(knex).getDataAsync({
              id: DEVICE_ID,
              timeRange: { ...range, end },
              downsample,
              ...options,
            });
          const energy = await getPowerAsync({ metric: "energy" });
          const volts = await getPowerAsync({
            metric: "volts",
            aggregates: ["avg", "min", "max", "count"],
          });

          assert.equal(energy.data!.units, "kWh");
          assert.lengthOf(energy.data!.statistics.sum!, DAYS);
          for (const [index, values] of valuesByDay().entries()) {
            const kilowattHours = summarize(values).sum / 60 / 1000;
            assert.closeTo(energy.data!.statistics.sum![index]!, kilowattHours, 1e-6);
          }
          const recorded = valuesByDay((time) => time.getUTCMinutes() % 20 === 0);
          for (const [index, values] of recorded.entries()) {
            const expected = summarize(values);
            for (const aggregate of ["avg", "min", "max", "count"] as const) {
              assert.closeTo(
                volts.data!.statistics[aggregate]![index]!,
                expected[aggregate],
                1e-3,
                `${aggregate} of day ${index}`,
              );
            }
          }
        });
      }

      it("returns the same days in pages of one", async () => {
        const repository = new SensorsRepository(knex);
        for (const downsample of ["1d", "1 day"]) {
          const query = {
            id: DEVICE_ID,
            timeRange: { ...range, end: downsample === "1d" ? range.end : endOf(dayStarts) },
            downsample,
          };
          const whole = await repository.getDataAsync(query);
          const pages: HistoryPage[] = [];
          let cursor: string | undefined;
          do {
            const page: HistoryPage = await repository.getDataAsync({
              ...query,
              limit: 1,
              ...(cursor && { cursor }),
            });
            pages.push(page);
            cursor = page.nextCursor;
          } while (cursor);

          assert.deepEqual(
            pages.map(({ xAxis }) => xAxis.values).flat(),
            whole.xAxis.values,
            downsample,
          );
          assert.deepEqual(
            pages.flatMap(({ data }) => data!.statistics.avg!),
            whole.data!.statistics.avg!,
            downsample,
          );
        }
      });
    });
  }

  it("has nothing for a range in which no day starts", async () => {
    process.env["TZ"] = "America/Los_Angeles";
    const timeRange = { start: "2026-03-07T09:00:00Z", end: "2026-03-07T20:00:00Z" };
    const query = { id: DEVICE_ID, timeRange, downsample: "1d" };
    const outputs = new OutputsRepository(knex);
    for (const page of [
      await new SensorsRepository(knex).getDataAsync(query),
      await outputs.getDataAsync(query),
      await outputs.getDataAsync({ ...query, metric: "watts" }),
    ]) {
      assert.deepEqual(page, { xAxis: { field: "time", values: [] }, data: null });
    }
  });

  describe("a day whose last summary is late", () => {
    let start: Date;
    const at = (minutes: number) => new Date(start.getTime() + minutes * MINUTE_MS);
    const DAY = 24 * 60;

    const refreshLateAsync = async (from: number, to: number) => {
      for (const view of VIEWS) {
        await refreshContinuousAggregateAsync(knex, view, {
          windowStart: at(from),
          windowEnd: at(to),
        });
      }
    };

    /** Records a value in each day, at its start and in its last minute, and one an hour into the day after. */
    const recordTwoDaysAsync = async (timeZone: string, firstDay: string) => {
      process.env["TZ"] = timeZone;
      start = new Date(firstDay);
      const logTimes = [0, DAY - 1, DAY, 2 * DAY - 1, 2 * DAY + 61].map(at);
      await knex("sensor_data").insert(
        logTimes.map((logTime) => ({
          sensor_id: LATE_DEVICE_ID,
          metric: "temperature",
          units: "°C",
          data: 20,
          logTime,
        })),
      );
      await knex("output_data").insert(
        logTimes.map((logTime) => ({
          output_id: LATE_DEVICE_ID,
          value: 20,
          controlMode: "manual",
          logTime,
          watts: 20,
        })),
      );
    };

    /** The days that each kind of history has, oldest first and counted from the first day. */
    const getDaysAsync = async () => {
      const query = {
        id: LATE_DEVICE_ID,
        timeRange: { start: at(0).toISOString(), end: at(DAY).toISOString() },
        downsample: "1d",
      };
      const sensors = new SensorsRepository(knex);
      const outputs = new OutputsRepository(knex);
      const pages = [
        await sensors.getDataAsync(query),
        await sensors.getDataAsync({ ...query, readingTypes: ["temperature"] }),
        await outputs.getDataAsync(query),
        await outputs.getDataAsync({ ...query, metric: "energy" }),
      ];
      return pages.map(({ xAxis }) =>
        xAxis.values
          .map((time) => (Date.parse(time) - start.getTime()) / (DAY * MINUTE_MS))
          .reverse(),
      );
    };

    afterEach(async () => {
      await knex("sensor_data").where("sensor_id", LATE_DEVICE_ID).delete();
      await knex("output_data").where("output_id", LATE_DEVICE_ID).delete();
      await refreshLateAsync(-60, 3 * DAY);
    });

    for (const { timeZone, firstDay, step } of [
      { timeZone: "America/Los_Angeles", firstDay: "2025-06-10T07:00:00Z", step: 60 },
      { timeZone: "Asia/Kolkata", firstDay: "2025-07-10T18:30:00Z", step: 5 },
    ]) {
      it(`is left out in ${timeZone} until the summary is ready`, async () => {
        await recordTwoDaysAsync(timeZone, firstDay);
        assert.deepEqual(await getDaysAsync(), [[], [], [], []]);

        // Windows start on the hour of UTC, which the days of India do not.
        await refreshLateAsync(-30, 2 * DAY - step);
        assert.deepEqual(await getDaysAsync(), [[0], [0], [0], [0]]);

        await refreshLateAsync(-30, 2 * DAY);
        assert.deepEqual(await getDaysAsync(), [
          [0, 1],
          [0, 1],
          [0, 1],
          [0, 1],
        ]);
      });
    }

    it("is included once there are newer summaries, as the late one may never come", async () => {
      await recordTwoDaysAsync("America/Los_Angeles", "2025-06-10T07:00:00Z");
      await refreshLateAsync(0, 2 * DAY - 60);
      await refreshLateAsync(2 * DAY + 60, 2 * DAY + 120);
      assert.deepEqual(await getDaysAsync(), [
        [0, 1],
        [0, 1],
        [0, 1],
        [0, 1],
      ]);
    });
  });

  it("accepts any range and percentile through the API", async () => {
    for (const path of ["sensors", "outputs"]) {
      const response = await request(server)
        .get(`/api/v2/${path}/${DEVICE_ID}/data`)
        .query({
          "timeRange.start": "0000-01-01T00:00:00Z",
          "timeRange.end": "9999-12-31T23:59:59Z",
          downsample: "1d",
          aggregates: ["avg", "percentile"],
          percentile: 0.5,
        })
        .expect(200);
      const { xAxis, data } = response.body.content;
      assert.isAbove(xAxis.values.length, 30);
      assert.lengthOf(data.statistics.percentile, xAxis.values.length);
      for (const value of xAxis.values) {
        assert.equal(new Date(value).getHours(), 0);
      }
    }
  });
});

/** Just before the day after the last one. */
function endOf(dayStarts: Date[]): string {
  return new Date(dayStarts.at(-1)!.getTime() - 1).toISOString();
}
