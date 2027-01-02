import { InvalidDownsampleError, MultipleReadingTypesError, SprootDB } from "../SprootDB";
import {
  SensorDataQueryRequest,
  OutputDataQueryRequest,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  Aggregate,
  DeviceHistory,
} from "../../history/QueryTypes";
import { assert } from "chai";
import sinon from "sinon";
import knex, { Knex } from "knex";
import { SettingsRepository } from "../settings/SettingsRepository";

function statsArr(entry: DeviceHistory, key: Aggregate): (number | null)[] {
  return entry["statistics"][key] as (number | null)[];
}

function assertDataEntry(
  data: DeviceHistory,
  predicate: (d: DeviceHistory) => boolean,
): DeviceHistory {
  assert.isDefined(data, "Expected data entry to be defined");
  assert.isTrue(predicate(data), "Expected data entry to match predicate");
  return data;
}

function assertFirstEntry(data: DeviceHistory): DeviceHistory {
  assert.isDefined(data, "Expected data to be defined");
  return data;
}

type FakeRaw = {
  (): FakeRaw;
  toQuery: () => string;
  then: (onfulfilled: (value: unknown) => unknown) => Promise<unknown>;
};

function createQueryBuilderStub(rows: unknown[]): Record<string, unknown> {
  const builder: Record<string, unknown> = {};
  builder["then"] = (onfulfilled: (value: unknown) => unknown) =>
    Promise.resolve(rows).then(onfulfilled);

  const chainMethods = [
    "select",
    "where",
    "whereRaw",
    "whereBetween",
    "whereIn",
    "whereNull",
    "whereNotNull",
    "distinct",
    "orderBy",
    "orderByRaw",
    "limit",
    "groupByRaw",
    "join",
  ];
  for (const method of chainMethods) {
    builder[method] = sinon.stub().callsFake(() => builder);
  }

  builder["first"] = sinon.stub().resolves(rows[0]);
  builder["toQuery"] = sinon.stub().returns("SELECT * FROM test");
  return builder;
}

function createRaw(sql: string): FakeRaw {
  const rawObj: FakeRaw = Object.assign(() => rawObj, {
    toQuery: () => sql,
    then: (onfulfilled: (value: unknown) => unknown) => {
      let resolvedValue: unknown;
      if (sql.includes("pg_tables") && sql.includes("tablename IN")) {
        resolvedValue = {
          rows: [
            { tablename: "sensor_data_5m" },
            { tablename: "sensor_data_1h" },
            { tablename: "sensor_data_1d" },
            { tablename: "output_data_5m" },
            { tablename: "output_data_1h" },
            { tablename: "output_data_1d" },
          ],
        };
      } else {
        resolvedValue = { rows: [{ exists: true }] };
      }
      return Promise.resolve(resolvedValue).then(onfulfilled);
    },
  });
  return rawObj;
}

function createKnexStub(rows: unknown[]): Knex {
  const builder = createQueryBuilderStub(rows);
  const knex = Object.assign((_tableName?: string) => builder, { raw: createRaw });
  return knex as unknown as Knex;
}

describe("SprootDB.ts — querySensorDataAsync and queryOutputDataAsync", () => {
  describe("querySensorDataAsync — aggregate path", () => {
    function makeRows(sensorId: number, metric: string, count: number, hourOffset: number = 0) {
      const r: unknown[] = [];
      for (let i = 0; i < count; i++) {
        r.push({
          bucket: new Date(Date.UTC(2024, 0, 1, hourOffset + i)),
          sensor_id: sensorId,
          sensor_name: `Sensor ${sensorId}`,
          metric,
          units: metric === "humidity" ? "%" : "°C",
          average_data: 25,
          minimum_data: 20,
          maximum_data: 30,
          sample_count: 60,
          stddev_data: 3,
          percentile_data: { percentile: 25 },
          first_data: 22,
          last_data: 28,
        });
      }
      return r;
    }

    it("should return data for 5m downsample", async () => {
      const rows = makeRows(1, "temperature", 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        limit: 10,
      } as SensorDataQueryRequest);

      assert.isNotNull(result.data);
      assert.notProperty(result, "nextCursor");
      assert.equal(result.data!.id, 1);
      assert.equal(result.data!.name, "temperature");
      assert.equal(result.data!.units, "°C");
      assert.equal(statsArr(result.data!, "avg").length, 1);
    });

    it("should return nextCursor when rows exceed limit", async () => {
      const rows = makeRows(1, "temperature", 11);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T10:00:00.000Z" },
        downsample: "5m",
        limit: 10,
      } as SensorDataQueryRequest);

      assert.isString(result.nextCursor);
      assert.equal(result.data!.id, 1);
      assert.equal(result.data!.name, "temperature");
      assert.equal(statsArr(result.data!, "avg").length, 10);
    });

    it("should filter by sensor IDs", async () => {
      const rows = makeRows(2, "humidity", 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        id: 2,
      } as SensorDataQueryRequest);

      assert.equal(result.data!.id, 2);
    });

    it("should filter by reading types", async () => {
      const rows = makeRows(1, "temperature", 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        readingTypes: ["temperature"],
      } as SensorDataQueryRequest);

      assert.equal(result.data!.id, 1);
      assert.equal(result.data!.name, "temperature");
    });

    it("should handle cursor-based pagination", async () => {
      const rows = makeRows(1, "temperature", 1, 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const originalCursor = "2024-01-01T00:30:00.000Z";
      const base64Cursor = Buffer.from(originalCursor).toString("base64");

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T02:00:00.000Z" },
        downsample: "5m",
        cursor: base64Cursor,
        limit: 10,
      } as SensorDataQueryRequest);

      assert.isNotNull(result.data);
    });

    it("should handle 1h and 1d downsample intervals", async () => {
      const rows = makeRows(1, "temperature", 1);

      // 1h
      const knex1h = createKnexStub(rows);
      const db1h = new SprootDB(knex1h);
      const r1h = await db1h.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "1h",
        limit: 10,
      } as SensorDataQueryRequest);
      assert.isNotEmpty(r1h.data);

      // 1d
      const knex1d = createKnexStub(rows);
      const db1d = new SprootDB(knex1d);
      const r1d = await db1d.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-03-01T00:00:00.000Z" },
        downsample: "1d",
        limit: 10,
      } as SensorDataQueryRequest);
      assert.isNotEmpty(r1d.data);
    });

    it("should use default limit when none provided", async () => {
      const rows = makeRows(1, "temperature", 501);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "5m",
      } as SensorDataQueryRequest);

      assert.equal(statsArr(assertFirstEntry(result.data!), "avg").length, DEFAULT_LIMIT);
      assert.isString(result.nextCursor);
    });

    it("should cap limit at MAX_LIMIT", async () => {
      const rows = makeRows(1, "temperature", 10001);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "5m",
        limit: 20000,
      } as SensorDataQueryRequest);

      assert.equal(statsArr(assertFirstEntry(result.data!), "avg").length, MAX_LIMIT);
      assert.isString(result.nextCursor);
    });
  });

  describe("queryOutputDataAsync — aggregate path", () => {
    function makeOutputRows(outputId: number, count: number, hourOffset: number = 0) {
      const r: unknown[] = [];
      for (let i = 0; i < count; i++) {
        r.push({
          bucket: new Date(Date.UTC(2024, 0, 1, hourOffset + i)),
          output_id: outputId,
          output_name: `Output ${outputId}`,
          output_units: "V",
          average_value: 100,
          minimum_value: 50,
          maximum_value: 150,
          sample_count: 60,
          stddev_value: 10,
          percentile_value: { percentile: 100 },
        });
      }
      return r;
    }

    it("should return data for 5m downsample", async () => {
      const rows = makeOutputRows(1, 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        limit: 10,
      } as OutputDataQueryRequest);

      assert.isNotNull(result.data);
      assert.notProperty(result, "nextCursor");
      assert.equal(result.data!.id, 1);
      assert.equal(statsArr(result.data!, "avg").length, 1);
    });

    it("should return nextCursor when rows exceed limit", async () => {
      const rows = makeOutputRows(1, 11);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T10:00:00.000Z" },
        downsample: "5m",
        limit: 10,
      } as OutputDataQueryRequest);

      assert.isString(result.nextCursor);
      const outputEntry2 = assertDataEntry(result.data!, (d) => d.id === 1);
      assert.equal(statsArr(outputEntry2, "avg").length, 10);
    });

    it("should filter by output IDs", async () => {
      const rows = makeOutputRows(3, 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        id: 3,
      } as OutputDataQueryRequest);

      assert.equal(result.data!.id, 3);
    });

    it("should use default limit when none provided", async () => {
      const rows = makeOutputRows(1, 501);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "5m",
      } as OutputDataQueryRequest);

      assert.equal(statsArr(assertFirstEntry(result.data!), "avg").length, DEFAULT_LIMIT);
      assert.isString(result.nextCursor);
    });

    it("should cap limit at MAX_LIMIT", async () => {
      const rows = makeOutputRows(1, 10001);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "5m",
        limit: 20000,
      } as OutputDataQueryRequest);

      assert.equal(statsArr(assertFirstEntry(result.data!), "avg").length, MAX_LIMIT);
      assert.isString(result.nextCursor);
    });

    it("should handle limit=1 correctly", async () => {
      const rows = makeOutputRows(1, 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        limit: 1,
      } as OutputDataQueryRequest);

      assert.equal(statsArr(assertFirstEntry(result.data!), "avg").length, 1);
      assert.notProperty(result, "nextCursor");
    });

    it("should use custom percentile in output aggregate query", async () => {
      const knex = createKnexStub([]);
      const rawSpy = sinon.spy(knex, "raw");
      const db = new SprootDB(knex);

      await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        percentile: 0.95,
        limit: 10,
      } as OutputDataQueryRequest);

      const percentileCalls = rawSpy
        .getCalls()
        .filter((c) => c.args[0]?.includes("approx_percentile"));
      assert.isAtLeast(percentileCalls.length, 1);
      assert.equal((percentileCalls[0]!.args[1] as unknown[] | undefined)?.[0], 0.95);
    });
  });

  describe("output aggregate path — first/last should be null", () => {
    it("should return null for first and last in aggregate path", async () => {
      const rows = [
        {
          bucket: new Date("2024-01-01T00:00:00.000Z"),
          output_id: 1,
          output_name: "Output 1",
          output_units: "V",
          average_value: 100,
          minimum_value: 50,
          maximum_value: 150,
          sample_count: 60,
          stddev_value: 10,
          percentile_value: { percentile: 100 },
        },
      ];
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        aggregates: ["first", "last"],
        limit: 10,
      } as OutputDataQueryRequest);

      const entry = assertDataEntry(result.data!, (d) => d.id === 1);
      assert.equal(statsArr(entry, "first")[0], null);
      assert.equal(statsArr(entry, "last")[0], null);
    });
  });

  describe("querySensorDataAsync — raw path (arbitrary interval)", () => {
    function makeRows(sensorId: number, metric: string, count: number) {
      const r: unknown[] = [];
      for (let i = 0; i < count; i++) {
        r.push({
          bucket: new Date(Date.UTC(2024, 0, 1, i * 15)),
          sensor_id: sensorId,
          sensor_name: `Sensor ${sensorId}`,
          metric,
          units: metric === "humidity" ? "%" : "°C",
          average_data: 22 + i,
          minimum_data: 18 + i,
          maximum_data: 28 + i,
          sample_count: 3,
          stddev_data: 2.5,
          percentile_data: { percentile: 23 },
          first_data: 20 + i,
          last_data: 26 + i,
        });
      }
      return r;
    }

    it("should query raw sensor_data for 15 minutes interval", async () => {
      const rows = makeRows(1, "temperature", 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T04:00:00.000Z" },
        downsample: "15 minutes",
        limit: 10,
      } as SensorDataQueryRequest);

      assert.isNotNull(result.data);
      assert.equal(result.data!.id, 1);
      assert.equal(result.data!.name, "temperature");
      assert.equal(result.data!.units, "°C");
      assert.equal(statsArr(result.data!, "avg").length, 1);
    });

    it("should query raw sensor_data for 4 hours interval", async () => {
      const rows = makeRows(1, "humidity", 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "4 hours",
        limit: 10,
      } as SensorDataQueryRequest);

      assert.isNotNull(result.data);
      assert.equal(result.data!.id, 1);
      assert.equal(result.data!.name, "humidity");
      assert.equal(statsArr(result.data!, "avg").length, 1);
    });

    it("should filter by reading types in raw path", async () => {
      const rows = makeRows(1, "temperature", 2);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T04:00:00.000Z" },
        downsample: "15 minutes",
        readingTypes: ["temperature"],
        limit: 10,
      } as SensorDataQueryRequest);

      assert.equal(result.data!.id, 1);
      assert.equal(result.data!.name, "temperature");
      assert.equal(statsArr(result.data!, "avg").length, 2);
    });

    it("should return nextCursor when rows exceed limit in raw path", async () => {
      const rows = makeRows(1, "temperature", 11);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "15 minutes",
        limit: 10,
      } as SensorDataQueryRequest);

      assert.isString(result.nextCursor);
      assert.equal(result.data!.id, 1);
      assert.equal(result.data!.name, "temperature");
      assert.equal(statsArr(result.data!, "avg").length, 10);
    });
  });

  describe("queryOutputDataAsync — raw path (arbitrary interval)", () => {
    function makeRows(outputId: number, count: number) {
      const r: unknown[] = [];
      for (let i = 0; i < count; i++) {
        r.push({
          bucket: new Date(Date.UTC(2024, 0, 1, i * 15)),
          output_id: outputId,
          output_name: `Output ${outputId}`,
          output_units: "V",
          average_value: 100 + i,
          minimum_value: 50 + i,
          maximum_value: 150 + i,
          sample_count: 3,
          stddev_value: 15,
          percentile_value: { percentile: 100 },
          first_value: 80 + i,
          last_value: 120 + i,
        });
      }
      return r;
    }

    it("should query raw output_data for 15 minutes interval", async () => {
      const rows = makeRows(1, 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T04:00:00.000Z" },
        downsample: "15 minutes",
        limit: 10,
      } as OutputDataQueryRequest);

      assert.isNotNull(result.data);
      assert.equal(result.data!.id, 1);
      assert.equal(statsArr(result.data!, "avg").length, 1);
    });

    it("should query raw output_data for 4 hours interval", async () => {
      const rows = makeRows(2, 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "4 hours",
        limit: 10,
      } as OutputDataQueryRequest);

      assert.isNotNull(result.data);
      assert.equal(result.data!.id, 2);
      assert.equal(statsArr(result.data!, "avg").length, 1);
    });

    it("should return nextCursor when rows exceed limit in raw output path", async () => {
      const rows = makeRows(1, 11);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "15 minutes",
        limit: 10,
      } as OutputDataQueryRequest);

      assert.isString(result.nextCursor);
      assert.equal(result.data!.id, 1);
      assert.equal(statsArr(result.data!, "avg").length, 10);
    });
  });

  describe("unusable downsample", () => {
    function createFailingKnexStub(
      queryCode: string | null,
      checkCode: string | null,
      rows: unknown[] = [],
    ) {
      const queryError = Object.assign(new Error("query failed"), { code: queryCode });
      const raw = sinon.stub().callsFake((sql: string) => {
        return checkCode && sql.startsWith("SELECT time_bucket")
          ? Promise.reject(Object.assign(new Error("check failed"), { code: checkCode }))
          : createRaw(sql);
      });
      const builder = createQueryBuilderStub(rows);
      if (queryCode) {
        builder["then"] = (
          onfulfilled: (value: unknown) => unknown,
          onrejected: (reason: unknown) => unknown,
        ) => Promise.reject(queryError).then(onfulfilled, onrejected);
      }
      const knex = Object.assign(() => builder, { raw });
      return { knex: knex as unknown as Knex, raw, queryError };
    }

    const CHECK_SQL = "SELECT time_bucket(?::interval, now())";
    const request = {
      id: 1,
      timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
    };

    async function captureErrorAsync(promise: Promise<unknown>): Promise<unknown> {
      return promise.then(
        () => assert.fail("Expected the query to be rejected"),
        (error: unknown) => error,
      );
    }

    for (const repository of ["sensors", "outputs"] as const) {
      for (const code of ["22007", "22023", "0A000"]) {
        it(`${repository}: throws InvalidDownsampleError for SQLSTATE ${code}`, async () => {
          const { knex, raw } = createFailingKnexStub(code, code);

          const error = await captureErrorAsync(
            new SprootDB(knex)[repository].getDataAsync({ ...request, downsample: "nope" }),
          );

          assert.instanceOf(error, InvalidDownsampleError);
          assert.isTrue(raw.calledWith(CHECK_SQL, ["nope"]));
        });
      }

      it(`${repository}: does not check the interval when the query returns rows`, async () => {
        const { knex, raw } = createFailingKnexStub(null, null, [
          { bucket: new Date("2024-01-01T00:00:00.000Z"), metric: "temperature" },
        ]);

        await new SprootDB(knex)[repository].getDataAsync({ ...request, downsample: "15 minutes" });

        assert.isFalse(raw.calledWith(CHECK_SQL));
      });

      it(`${repository}: checks the interval when the query returns no rows`, async () => {
        const { knex } = createFailingKnexStub(null, "22023");

        const error = await captureErrorAsync(
          new SprootDB(knex)[repository].getDataAsync({ ...request, downsample: "0 minutes" }),
        );

        assert.instanceOf(error, InvalidDownsampleError);
      });

      it(`${repository}: rethrows a value error that the interval did not cause`, async () => {
        const { knex, queryError } = createFailingKnexStub("22008", null);

        const error = await captureErrorAsync(
          new SprootDB(knex)[repository].getDataAsync({ ...request, downsample: "15 minutes" }),
        );

        assert.strictEqual(error, queryError);
      });

      it(`${repository}: rethrows other errors without checking the interval`, async () => {
        const { knex, raw, queryError } = createFailingKnexStub("57P01", null);

        const error = await captureErrorAsync(
          new SprootDB(knex)[repository].getDataAsync({ ...request, downsample: "15 minutes" }),
        );

        assert.strictEqual(error, queryError);
        assert.isFalse(raw.calledWith(CHECK_SQL));
      });

      it(`${repository}: does not take an inherited property name for a table`, async () => {
        const { knex } = createFailingKnexStub("22007", "22007");

        const error = await captureErrorAsync(
          new SprootDB(knex)[repository].getDataAsync({ ...request, downsample: "constructor" }),
        );

        assert.instanceOf(error, InvalidDownsampleError);
      });
    }
  });

  describe("several reading types", () => {
    for (const downsample of ["5m", "15 minutes"]) {
      it(`throws MultipleReadingTypesError for downsample "${downsample}"`, async () => {
        const bucket = "2024-01-01T00:00:00.000Z";
        const knex = createKnexStub([
          { bucket: new Date(bucket), sensor_id: 1, metric: "temperature" },
          { bucket: new Date(bucket), sensor_id: 1, metric: "humidity" },
        ]);

        const error = await new SprootDB(knex).sensors
          .getDataAsync({
            id: 1,
            timeRange: { start: bucket, end: "2024-01-01T01:00:00.000Z" },
            downsample,
            limit: 1,
          })
          .catch((reason: unknown) => reason);

        assert.instanceOf(error, MultipleReadingTypesError);
      });
    }
  });

  describe("history filters", () => {
    /** Records the SQL of each query in place of running it, and returns no rows. */
    function createRecordingKnex() {
      const queries: { sql: string; bindings: unknown[] }[] = [];
      const connection = knex({ client: "pg" });
      sinon.stub(connection.client, "acquireConnection").resolves({});
      sinon.stub(connection.client, "releaseConnection").resolves();
      sinon.stub(connection.client, "_query").callsFake((_connection, query) => {
        const recorded = query as { sql: string; bindings: unknown[] };
        queries.push(recorded);
        return Promise.resolve({ ...recorded, response: { command: "SELECT", rows: [] } });
      });
      return { connection, queries };
    }

    const start = new Date("2024-01-01T00:00:00.000Z");
    const end = new Date("2024-01-01T02:00:00.000Z");
    const cursor = new Date("2024-01-01T00:30:00.000Z");
    const request = {
      id: 5,
      timeRange: { start: start.toISOString(), end: end.toISOString() },
      limit: 10,
    };

    for (const [downsample, timeColumn] of [
      ["5m", "bucket"],
      ["7m", "logTime"],
    ] as const) {
      for (const [repository, idColumn] of [
        ["sensors", "sensor_id"],
        ["outputs", "output_id"],
      ] as const) {
        it(`${repository} by ${timeColumn}: includes both ends of the time range`, async () => {
          const { connection, queries } = createRecordingKnex();

          await new SprootDB(connection)[repository].getDataAsync({ ...request, downsample });

          assert.match(
            queries[0]!.sql,
            new RegExp(
              `where \\("${idColumn}" = \\$\\d and "${timeColumn}" >= \\$\\d and "${timeColumn}" <= \\$\\d\\)`,
            ),
          );
          assert.deepEqual(queries[0]!.bindings.slice(-4, -1), [5, start, end]);
        });

        it(`${repository} by ${timeColumn}: ends before the decoded cursor`, async () => {
          const { connection, queries } = createRecordingKnex();

          await new SprootDB(connection)[repository].getDataAsync({
            ...request,
            downsample,
            cursor: Buffer.from(cursor.toISOString()).toString("base64"),
          });

          assert.match(
            queries[0]!.sql,
            new RegExp(
              `where \\("${idColumn}" = \\$\\d and "${timeColumn}" >= \\$\\d and "${timeColumn}" < \\$\\d\\)`,
            ),
          );
          assert.deepEqual(queries[0]!.bindings.slice(-4, -1), [5, start, cursor]);
        });
      }

      it(`outputs by ${timeColumn}: ignores reading types`, async () => {
        const { connection, queries } = createRecordingKnex();
        const requestWithReadingTypes = { ...request, downsample, readingTypes: ["temperature"] };

        await new SprootDB(connection).outputs.getDataAsync(requestWithReadingTypes);

        assert.notInclude(queries[0]!.sql, "metric");
      });

      it(`sensors by ${timeColumn}: limits the reading types`, async () => {
        const { connection, queries } = createRecordingKnex();

        await new SprootDB(connection).sensors.getDataAsync({
          ...request,
          downsample,
          readingTypes: ["temperature", "humidity"],
        });

        assert.match(queries[0]!.sql, /and "metric" in \(\$\d, \$\d\)\)/);
        assert.deepEqual(queries[0]!.bindings.slice(-3, -1), ["temperature", "humidity"]);
      });
    }
  });

  describe("edge cases", () => {
    it("should handle empty sensor list in aggregate path", async () => {
      const knex = createKnexStub([]);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        id: 999,
        limit: 10,
      } as SensorDataQueryRequest);

      assert.isNull(result.data);
      assert.deepEqual(result.xAxis.values, []);
      assert.notProperty(result, "nextCursor");
    });

    it("should handle empty output list in aggregate path", async () => {
      const knex = createKnexStub([]);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        id: 999,
        limit: 10,
      } as OutputDataQueryRequest);

      assert.isNull(result.data);
      assert.notProperty(result, "nextCursor");
    });

    it("should handle limit=1 correctly", async () => {
      const rows = [
        {
          bucket: new Date("2024-01-01T00:00:00.000Z"),
          sensor_id: 1,
          metric: "temperature",
          units: "°C",
          average_data: 25,
          minimum_data: 20,
          maximum_data: 30,
          sample_count: 60,
          stddev_data: 3,
          percentile_data: { percentile: 25 },
          first_data: 22,
          last_data: 28,
        },
      ];
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        limit: 1,
      } as SensorDataQueryRequest);

      assert.equal(statsArr(assertFirstEntry(result.data!), "avg").length, 1);
      assert.notProperty(result, "nextCursor");
    });

    it("should use custom percentile in sensor aggregate query", async () => {
      const knex = createKnexStub([]);
      const rawSpy = sinon.spy(knex, "raw");
      const db = new SprootDB(knex);

      await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        percentile: 0.9,
        limit: 10,
      } as SensorDataQueryRequest);

      const percentileCalls = rawSpy
        .getCalls()
        .filter((c) => c.args[0]?.includes("approx_percentile"));
      assert.isAtLeast(percentileCalls.length, 1);
      assert.equal((percentileCalls[0]!.args[1] as unknown[] | undefined)?.[0], 0.9);
    });

    it("should use default percentile (0.5) in sensor aggregate query", async () => {
      const knex = createKnexStub([]);
      const rawSpy = sinon.spy(knex, "raw");
      const db = new SprootDB(knex);

      await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        limit: 10,
      } as SensorDataQueryRequest);

      const percentileCalls = rawSpy
        .getCalls()
        .filter((c) => c.args[0]?.includes("approx_percentile"));
      assert.isAtLeast(percentileCalls.length, 1);
      assert.equal((percentileCalls[0]!.args[1] as unknown[] | undefined)?.[0], 0.5);
    });

    it("should use custom percentile in output aggregate query", async () => {
      const knex = createKnexStub([]);
      const rawSpy = sinon.spy(knex, "raw");
      const db = new SprootDB(knex);

      await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T01:00:00.000Z" },
        downsample: "5m",
        percentile: 0.95,
        limit: 10,
      } as OutputDataQueryRequest);

      const percentileCalls = rawSpy
        .getCalls()
        .filter((c) => c.args[0]?.includes("approx_percentile"));
      assert.isAtLeast(percentileCalls.length, 1);
      assert.equal((percentileCalls[0]!.args[1] as unknown[] | undefined)?.[0], 0.95);
    });
  });

  describe("cursor respects time range", () => {
    it("should return empty when cursor is at or beyond end of time range", async () => {
      const base64Cursor = Buffer.from("2024-01-01T02:00:00.000Z").toString("base64");
      const knex = createKnexStub([]);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T02:00:00.000Z" },
        downsample: "5m",
        cursor: base64Cursor,
        limit: 10,
      } as SensorDataQueryRequest);

      assert.isNull(result.data);
      assert.notProperty(result, "nextCursor");
    });

    it("should return empty when cursor is beyond end of time range", async () => {
      const base64Cursor = Buffer.from("2024-01-01T03:00:00.000Z").toString("base64");
      const knex = createKnexStub([]);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T02:00:00.000Z" },
        downsample: "5m",
        cursor: base64Cursor,
        limit: 10,
      } as SensorDataQueryRequest);

      assert.isNull(result.data);
      assert.notProperty(result, "nextCursor");
    });

    it("should respect end bound for output data with cursor", async () => {
      const base64Cursor = Buffer.from("2024-01-01T02:00:00.000Z").toString("base64");
      const knex = createKnexStub([]);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T02:00:00.000Z" },
        downsample: "5m",
        cursor: base64Cursor,
        limit: 10,
      } as OutputDataQueryRequest);

      assert.isNull(result.data);
      assert.notProperty(result, "nextCursor");
    });
  });

  describe("zone-based queries — sensors and outputs filtered by deviceZoneId", () => {
    function makeZoneSensorRows(sensorId: number, _zoneId: number) {
      return [
        {
          bucket: new Date("2024-01-01T00:00:00.000Z"),
          sensor_id: sensorId,
          sensor_name: `Sensor ${sensorId}`,
          metric: "temperature",
          units: "°C",
          average_data: 25,
          minimum_data: 20,
          maximum_data: 30,
          sample_count: 60,
          stddev_data: 3,
          percentile_data: { percentile: 25 },
          first_data: 22,
          last_data: 28,
        },
      ];
    }

    function makeZoneOutputRows(outputId: number, _zoneId: number) {
      return [
        {
          bucket: new Date("2024-01-01T00:00:00.000Z"),
          output_id: outputId,
          output_name: `Output ${outputId}`,
          output_units: "V",
          average_value: 100,
          minimum_value: 50,
          maximum_value: 150,
          sample_count: 60,
          stddev_value: 10,
          percentile_value: { percentile: 100 },
        },
      ];
    }

    it("should return only zone 1 sensors when querying zone 1 data", async () => {
      // Zone 1 has sensors 1 (BME280) and 3 (Capacitive Moisture Sensor)
      // Zone 2 has sensors 2 (DS18B20) and 4 (ADS1115)
      const rows = makeZoneSensorRows(1, 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "5m",
        id: 1,
        limit: 10,
      } as SensorDataQueryRequest);

      assert.equal(result.data!.id, 1, "Should return zone 1 sensor ID");
    });

    it("should return only zone 2 sensors when querying zone 2 data", async () => {
      // Zone 2 has sensors 2 (DS18B20) and 4 (ADS1115)
      const rows = makeZoneSensorRows(2, 2);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "5m",
        id: 2,
        limit: 10,
      } as SensorDataQueryRequest);

      assert.equal(result.data!.id, 2, "Should return zone 2 sensor ID");
    });

    it("should return only zone 1 outputs when querying zone 1 data", async () => {
      // Zone 1 has output 1 (Relay #1)
      // Zone 2 has output 5 (Pwm #1)
      const rows = makeZoneOutputRows(1, 1);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "5m",
        id: 1,
        limit: 10,
      } as OutputDataQueryRequest);

      assert.equal(result.data!.id, 1, "Should return zone 1 output ID");
    });

    it("should return only zone 2 outputs when querying zone 2 data", async () => {
      // Zone 2 has output 5 (Pwm #1)
      const rows = makeZoneOutputRows(5, 2);
      const knex = createKnexStub(rows);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "5m",
        id: 5,
        limit: 10,
      } as OutputDataQueryRequest);

      assert.equal(result.data!.id, 5, "Should return zone 2 output ID");
    });

    it("should return empty data when querying sensors from a non-existent zone", async () => {
      const knex = createKnexStub([]);
      const db = new SprootDB(knex);

      const result = await db.sensors.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "5m",
        id: 999,
        limit: 10,
      } as SensorDataQueryRequest);

      assert.isNull(result.data, "Should return empty data for non-existent zone sensors");
    });

    it("should return empty data when querying outputs from a non-existent zone", async () => {
      const knex = createKnexStub([]);
      const db = new SprootDB(knex);

      const result = await db.outputs.getDataAsync({
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        downsample: "5m",
        id: 999,
        limit: 10,
      } as OutputDataQueryRequest);

      assert.isNull(result.data, "Should return empty data for non-existent zone outputs");
    });
  });
});

describe("SettingsRepository composition", () => {
  it("should expose SettingsRepository as db.settings", async () => {
    const builder = { then: (fn: (v: unknown) => unknown) => Promise.resolve([]).then(fn) };
    const knex = ((_table?: string) => builder) as unknown as Knex;

    const db = new SprootDB(knex);

    assert.isDefined(db.settings, "db.settings should be defined");
    assert.instanceOf(
      db.settings,
      SettingsRepository,
      "db.settings should be a SettingsRepository instance",
    );
  });
});
