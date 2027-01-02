import {
  OUTPUT_AGGREGATE_TABLES,
  BUCKET_MINUTES_TO_SENSOR_TABLE,
  BUCKET_MINUTES_TO_OUTPUT_TABLE,
  DOWNSAMPLE_TO_BUCKET_MINUTES,
  SENSOR_AGGREGATE_TABLES,
} from "../../history/QueryTypes";
import {
  buildHistoryPage,
  buildOutputRawQuery,
  buildSensorRawQuery,
  extractPercentile,
  extractRowAggregates,
  getLookbackDate,
  getPageLimit,
  getRecentTailStart,
  normalizeBucketMinutes,
  OUTPUT_HISTORY_COLUMNS,
  SENSOR_HISTORY_COLUMNS,
  timeBucket,
} from "../historyQueries";
import { assert } from "chai";
import knex from "knex";

describe("history tables", () => {
  it("should export correct aggregate table mappings", () => {
    assert.deepStrictEqual(SENSOR_AGGREGATE_TABLES, {
      "5m": "sensor_data_5m",
      "1h": "sensor_data_1h",
      "1d": "sensor_data_1d",
    });
    assert.deepStrictEqual(OUTPUT_AGGREGATE_TABLES, {
      "5m": "output_data_5m",
      "1h": "output_data_1h",
      "1d": "output_data_1d",
    });
  });

  it("should export correct bucket minutes to table mappings", () => {
    assert.deepStrictEqual(BUCKET_MINUTES_TO_SENSOR_TABLE, {
      5: "sensor_data_5m",
      60: "sensor_data_1h",
      1440: "sensor_data_1d",
    });
    assert.deepStrictEqual(BUCKET_MINUTES_TO_OUTPUT_TABLE, {
      5: "output_data_5m",
      60: "output_data_1h",
      1440: "output_data_1d",
    });
  });

  it("should export correct downsample mappings", () => {
    assert.deepStrictEqual(DOWNSAMPLE_TO_BUCKET_MINUTES, {
      "5m": 5,
      "1h": 60,
      "1d": 1440,
    });
  });
});

describe("normalizeBucketMinutes", () => {
  it("should return the value for valid input", () => {
    assert.strictEqual(normalizeBucketMinutes(5), 5);
    assert.strictEqual(normalizeBucketMinutes(15), 15);
    assert.strictEqual(normalizeBucketMinutes(60), 60);
  });

  it("should throw for non-integer values", () => {
    assert.throws(() => normalizeBucketMinutes(5.5), Error);
  });

  it("should throw for zero", () => {
    assert.throws(() => normalizeBucketMinutes(0), Error);
  });

  it("should throw for negative values", () => {
    assert.throws(() => normalizeBucketMinutes(-5), Error);
  });
});

describe("getLookbackDate", () => {
  it("should subtract the correct number of minutes", () => {
    const since = new Date("2024-01-15T12:00:00.000Z");
    const result = getLookbackDate(since, 30);
    const expected = new Date("2024-01-15T11:30:00.000Z");
    assert.strictEqual(result.getTime(), expected.getTime());
  });

  it("should handle 0 minutes", () => {
    const since = new Date("2024-01-15T12:00:00.000Z");
    const result = getLookbackDate(since, 0);
    assert.strictEqual(result.getTime(), since.getTime());
  });
});

describe("getRecentTailStart", () => {
  it("should return tailStart when it is after lookbackDate", () => {
    const since = new Date("2024-01-15T12:00:00.000Z");
    const result = getRecentTailStart(since, 60, 5);
    const expected = new Date("2024-01-15T11:55:00.000Z");
    assert.strictEqual(result.getTime(), expected.getTime());
  });

  it("should return lookbackDate when it is after tailStart", () => {
    const since = new Date("2024-01-15T12:00:00.000Z");
    const result = getRecentTailStart(since, 10, 5);
    const expected = new Date("2024-01-15T11:55:00.000Z");
    assert.strictEqual(result.getTime(), expected.getTime());
  });
});

describe("extractPercentile", () => {
  it("should extract percentile from object with 'percentile' key", () => {
    const result = extractPercentile({ percentile: 75.5 });
    assert.strictEqual(result, 75.5);
  });

  it("should extract percentile from object with 'p50' key", () => {
    const result = extractPercentile({ p50: 50 });
    assert.strictEqual(result, 50);
  });

  it("should return direct numbers", () => {
    const result = extractPercentile(75.5);
    assert.strictEqual(result, 75.5);
  });

  it("should extract from array", () => {
    const result = extractPercentile([42]);
    assert.strictEqual(result, 42);
  });

  it("should return null for null input", () => {
    assert.isNull(extractPercentile(null));
  });

  it("should return null for undefined input", () => {
    assert.isNull(extractPercentile(undefined));
  });

  it("should return null for empty array", () => {
    assert.isNull(extractPercentile([]));
  });
});

describe("extractRowAggregates", () => {
  it("should extract all sensor aggregate fields", () => {
    const row = {
      bucket: new Date("2024-01-15T10:00:00.000Z"),
      average_data: 22,
      minimum_data: 20,
      maximum_data: 24,
      sample_count: 3,
      stddev_data: 2,
      percentile_data: { percentile: 22 },
      first_data: 20,
      last_data: 24,
    };
    const result = extractRowAggregates(row, [
      "min",
      "max",
      "avg",
      "count",
      "sum",
      "stddev",
      "percentile",
      "first",
      "last",
    ]);
    const v = result as Record<string, number | null>;
    assert.strictEqual(v["min"], 20);
    assert.strictEqual(v["max"], 24);
    assert.strictEqual(v["avg"], 22);
    assert.strictEqual(v["count"], 3);
    assert.strictEqual(v["sum"], 66);
    assert.strictEqual(v["stddev"], 2);
    assert.strictEqual(v["percentile"], 22);
    assert.strictEqual(v["first"], 20);
    assert.strictEqual(v["last"], 24);
  });

  it("should only extract requested aggregates", () => {
    const row = {
      bucket: new Date("2024-01-15T10:00:00.000Z"),
      average_data: 22,
      minimum_data: 20,
      maximum_data: 24,
    };
    const result = extractRowAggregates(row, ["avg"]);
    const v = result as Record<string, number | null>;
    assert.strictEqual(v["avg"], 22);
    assert.isUndefined(v["min"]);
    assert.isUndefined(v["max"]);
  });

  it("should handle null values", () => {
    const row = {
      bucket: new Date("2024-01-15T10:00:00.000Z"),
      minimum_data: null,
      maximum_data: null,
      sample_count: null,
    };
    const result = extractRowAggregates(row, ["min", "max", "count"]);
    const v = result as Record<string, number | null>;
    assert.isNull(v["min"]);
    assert.isNull(v["max"]);
    assert.isNull(v["count"]);
  });

  it("should throw when row is missing bucket column", () => {
    const row = {
      average_data: 22,
      minimum_data: 20,
      maximum_data: 24,
      sample_count: 3,
    };
    assert.throws(
      () => extractRowAggregates(row, ["min", "max", "avg"]),
      /missing required 'bucket'/,
    );
  });

  it("should return null for non-numeric string inputs", () => {
    const row = {
      bucket: new Date("2024-01-15T10:00:00.000Z"),
      average_data: "abc",
      minimum_data: "xyz",
      maximum_data: "123",
      sample_count: "not_a_number",
      stddev_data: "not_a_number",
    };
    const result = extractRowAggregates(row, ["min", "max", "avg", "count", "sum", "stddev"]);
    const v = result as Record<string, number | null>;
    assert.strictEqual(v["min"], null);
    assert.strictEqual(v["max"], 123);
    assert.strictEqual(v["avg"], null);
    assert.strictEqual(v["count"], null);
    assert.strictEqual(v["sum"], null);
    assert.strictEqual(v["stddev"], null);
  });

  it("should prefer the row's own sum over one from avg and count", () => {
    const row = {
      bucket: new Date("2024-01-01"),
      average_value: 1,
      sample_count: 60,
      sum_value: "0.25",
    };
    assert.strictEqual(extractRowAggregates(row, ["sum"], "_value")["sum"], 0.25);
  });

  it("should return null for sum when avg or count is NaN", () => {
    const row = {
      bucket: new Date("2024-01-15T10:00:00.000Z"),
      average_data: "invalid",
      minimum_data: 20,
      maximum_data: 24,
      sample_count: 5,
    };
    const result = extractRowAggregates(row, ["sum"]);
    const v = result as Record<string, number | null>;
    assert.strictEqual(v["sum"], null);
  });
});

describe("extractOutputAggregateValue (via extractRowAggregates)", () => {
  it("should extract all output aggregate fields", () => {
    const row = {
      bucket: new Date("2024-01-15T10:00:00.000Z"),
      average_value: 0.5,
      minimum_value: 0,
      maximum_value: 1,
      sample_count: 10,
      stddev_value: 0.3,
      percentile_value: { percentile: 0.8 },
    };
    const result = extractRowAggregates(
      row,
      ["min", "max", "avg", "count", "sum", "stddev", "percentile", "first", "last"],
      "_value",
    );
    const v = result as Record<string, number | null>;
    assert.strictEqual(v["min"], 0);
    assert.strictEqual(v["max"], 1);
    assert.strictEqual(v["avg"], 0.5);
    assert.strictEqual(v["count"], 10);
    assert.strictEqual(v["sum"], 5);
    assert.strictEqual(v["stddev"], 0.3);
    assert.strictEqual(v["percentile"], 0.8);
    assert.isNull(v["first"]);
    assert.isNull(v["last"]);
  });

  it("should extract first_value and last_value when present", () => {
    const row = {
      bucket: new Date("2024-01-15T10:00:00.000Z"),
      average_value: 0.5,
      minimum_value: 0,
      maximum_value: 1,
      sample_count: 10,
      stddev_value: 0.3,
      percentile_value: { percentile: 0.8 },
      first_value: 0.1,
      last_value: 0.9,
    };
    const result = extractRowAggregates(row, ["first", "last"], "_value");
    const v = result as Record<string, number | null>;
    assert.strictEqual(v["first"], 0.1);
    assert.strictEqual(v["last"], 0.9);
  });
});

describe("getPageLimit", () => {
  it("uses the default without a limit, and caps a larger one", () => {
    assert.equal(getPageLimit({}), 500);
    assert.equal(getPageLimit({ limit: 7 }), 7);
    assert.equal(getPageLimit({ limit: 10001 }), 10000);
  });
});

describe("buildHistoryPage", () => {
  const sensorRow = (time: string, average: number) => ({
    bucket: new Date(time),
    sensor_id: 1,
    metric: "temperature",
    units: "°C",
    average_data: average,
    minimum_data: average - 1,
  });
  const NEWEST = "2024-01-15T10:10:00.000Z";
  const MIDDLE = "2024-01-15T10:05:00.000Z";
  const OLDEST = "2024-01-15T10:00:00.000Z";
  const rows = [sensorRow(NEWEST, 24), sensorRow(MIDDLE, 23), sensorRow(OLDEST, 22)];

  it("lists each requested aggregate in the order of the times, newest first", () => {
    assert.deepEqual(buildHistoryPage(rows, 3, SENSOR_HISTORY_COLUMNS, ["avg", "min"]), {
      xAxis: { field: "time", values: [NEWEST, MIDDLE, OLDEST] },
      data: {
        id: 1,
        name: "temperature",
        units: "°C",
        statistics: { avg: [24, 23, 22], min: [23, 22, 21] },
      },
    });
  });

  it("leaves out the row past the limit and points the cursor at the last one returned", () => {
    const page = buildHistoryPage(rows, 2, SENSOR_HISTORY_COLUMNS, ["avg"]);

    assert.deepEqual(page.xAxis.values, [NEWEST, MIDDLE]);
    assert.deepEqual(page.data!.statistics, { avg: [24, 23] });
    assert.equal(Buffer.from(page.nextCursor!, "base64").toString(), MIDDLE);
  });

  it("reads the columns of outputs", () => {
    const row = {
      bucket: new Date(NEWEST),
      output_id: 2,
      output_name: "Fan",
      output_units: "%",
      average_value: "50.5",
    };

    assert.deepEqual(buildHistoryPage([row], 1, OUTPUT_HISTORY_COLUMNS, ["avg"]), {
      xAxis: { field: "time", values: [NEWEST] },
      data: { id: 2, name: "Fan", units: "%", statistics: { avg: [50.5] } },
    });
  });

  it("has no data or cursor without rows", () => {
    assert.deepEqual(buildHistoryPage([], 10, SENSOR_HISTORY_COLUMNS, ["avg"]), {
      xAxis: { field: "time", values: [] },
      data: null,
    });
  });
});

describe("raw query builders", () => {
  const connection = knex({ client: "pg" });
  const noFilter = () => {};
  const interval = "1m', now()) AS bucket, (SELECT 1) --";

  for (const [name, buildQuery] of [
    ["buildSensorRawQuery", buildSensorRawQuery],
    ["buildOutputRawQuery", buildOutputRawQuery],
  ] as const) {
    it(`${name} binds the interval instead of writing it into the SQL`, () => {
      const { sql, bindings } = buildQuery(
        connection,
        timeBucket(connection, interval),
        noFilter,
        10,
      ).toSQL();

      assert.include(sql, 'time_bucket(?::interval, "logTime") AS bucket');
      assert.notInclude(sql, "SELECT 1");
      assert.deepEqual(bindings, [interval, 0.5, 11]);
    });

    it(`${name} uses the requested percentile`, () => {
      const query = buildQuery(
        connection,
        timeBucket(connection, "15 minutes"),
        noFilter,
        10,
        0.95,
      );

      assert.deepEqual(query.toSQL().bindings, ["15 minutes", 0.95, 11]);
    });
  }
});
