import {
  validateSensorDataQueryRequest,
  validateOutputDataQueryRequest,
  DEFAULT_AGGREGATES,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  MAX_ARRAY_SIZE,
} from "../QueryTypes";
import { assert } from "chai";

describe("QueryTypes validation — sensor data", () => {
  it("should normalize GET params and dotted timeRange query fields", () => {
    const result = validateSensorDataQueryRequest(
      { id: "1" },
      {
        "timeRange.start": "2024-01-01T00:00:00.000Z",
        "timeRange.end": "2024-01-02T00:00:00.000Z",
        limit: "100",
        aggregates: "avg",
        readingTypes: "temperature",
        percentile: "0.95",
      },
    );
    assert.isTrue(result.valid);
    if (result.valid) {
      const d = result.data as Record<string, unknown>;
      assert.strictEqual(d["id"], 1);
      assert.strictEqual(d["limit"], 100);
      assert.strictEqual(d["percentile"], 0.95);
      assert.deepStrictEqual(d["aggregates"], ["avg"]);
      assert.deepStrictEqual(d["readingTypes"], ["temperature"]);
      assert.deepStrictEqual(d["timeRange"], {
        start: "2024-01-01T00:00:00.000Z",
        end: "2024-01-02T00:00:00.000Z",
      });
    }
  });

  it("should normalize bracketed timeRange query fields", () => {
    const result = validateSensorDataQueryRequest(
      { id: "2" },
      {
        "timeRange[start]": "2024-01-01T00:00:00.000Z",
        "timeRange[end]": "2024-01-02T00:00:00.000Z",
      },
    );
    assert.isTrue(result.valid);
    if (result.valid) {
      const d = result.data as Record<string, unknown>;
      assert.strictEqual(d["id"], 2);
    }
  });

  it("should validate a complete valid request", () => {
    const body = {
      timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
      downsample: "5m",
      cursor: Buffer.from("2024-01-01T12:00:00.000Z").toString("base64"),
      limit: 100,
      id: 1,
      readingTypes: ["temperature", "humidity"],
      aggregates: ["avg", "min", "max"],
      percentile: 0.95,
    };
    const result = validateSensorDataQueryRequest({}, body);
    assert.isTrue(result.valid);
    if (result.valid) {
      const d = result.data as Record<string, unknown>;
      assert.strictEqual(d["id"], 1);
      assert.strictEqual(d["percentile"], 0.95);
    }
  });

  it("should reject missing timeRange", () => {
    const result = validateSensorDataQueryRequest({}, {});
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "timeRange is required");
    }
  });

  it("should reject invalid timeRange dates", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "not-a-date", end: "2024-01-02T00:00:00.000Z" },
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "not a valid ISO 8601 date");
    }
  });

  it("should reject end before start", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-02T00:00:00.000Z", end: "2024-01-01T00:00:00.000Z" },
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "timeRange.end must be after timeRange.start");
    }
  });

  it("should reject equal start and end dates", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-01T00:00:00.000Z" },
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "timeRange.end must be after timeRange.start");
    }
  });

  it("should accept any non-empty downsample string", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        downsample: "30m",
      },
    );
    assert.isTrue(result.valid);
  });

  it("should reject empty or whitespace-only downsample", () => {
    const resultEmpty = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        downsample: "",
      },
    );
    assert.isFalse(resultEmpty.valid);
    if (!resultEmpty.valid) {
      assert.include(resultEmpty.errors[0], "downsample must not be empty");
    }
    const resultWhitespace = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        downsample: "   ",
      },
    );
    assert.isFalse(resultWhitespace.valid);
    if (!resultWhitespace.valid) {
      assert.include(resultWhitespace.errors[0], "downsample must not be empty");
    }
  });

  for (const [field, start, end, timestamp] of [
    ["timeRange.start", "-000001-01-01T00:00:00Z", "2024-01-02", "2024-01-01"],
    ["timeRange.end", "2024-01-01", "+010000-01-01T00:00:00Z", "2024-01-01"],
    ["cursor", "2024-01-01", "2024-01-02", "+010000-01-01T00:00:00Z"],
  ] as const) {
    it(`should reject a ${field} outside the years 0 to 9999`, () => {
      const result = validateSensorDataQueryRequest(
        { id: 1 },
        { timeRange: { start, end }, cursor: Buffer.from(timestamp).toString("base64") },
      );

      assert.isFalse(result.valid);
      if (!result.valid) {
        assert.lengthOf(result.errors, 1);
        assert.include(result.errors[0], field);
      }
    });
  }

  it("should reject invalid cursor (non-base64)", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        cursor: "!!!not-base64!!!",
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "invalid timestamp");
    }
  });

  it("should reject invalid cursor (valid base64 but invalid date)", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        cursor: Buffer.from("not-a-date").toString("base64"),
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "invalid timestamp");
    }
  });

  it("should reject cursor with empty string", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        cursor: "",
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "invalid timestamp");
    }
  });

  it("should reject limit exceeding MAX_LIMIT", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        limit: MAX_LIMIT + 1,
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], `must not exceed ${MAX_LIMIT}`);
    }
  });

  it("should reject non-integer limit", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        limit: 3.5,
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "integer");
    }
  });

  it("should reject non-positive id", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 0,
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "positive integer");
    }
  });

  it("should reject non-integer id", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1.5,
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "integer");
    }
  });

  it("should reject non-number id", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: "not-a-number",
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "positive integer");
    }
  });

  it("should reject NaN id", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: NaN,
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "positive integer");
    }
  });

  it("should reject invalid aggregates", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        aggregates: ["avg", "invalid_agg"],
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "valid aggregate names");
    }
  });

  it("should reject percentile outside 0-1 range", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        percentile: 1.5,
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "between 0 and 1");
    }
  });

  it("should reject NaN percentile", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        percentile: NaN,
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "must be a number");
    }
  });

  it("should accept percentile boundary values 0 and 1", () => {
    const result0 = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        percentile: 0,
      },
    );
    assert.isTrue(result0.valid);
    const result1 = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        percentile: 1,
      },
    );
    assert.isTrue(result1.valid);
  });

  it("should reject negative percentile", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        percentile: -0.1,
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "between 0 and 1");
    }
  });

  it("should use defaults when optional fields omitted", () => {
    const body = {
      timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
      id: 1,
    };
    const result = validateSensorDataQueryRequest({}, body);
    assert.isTrue(result.valid);
    if (result.valid) {
      const d = result.data as Record<string, unknown>;
      assert.strictEqual(d["limit"], DEFAULT_LIMIT);
      assert.deepStrictEqual(d["aggregates"], DEFAULT_AGGREGATES);
      assert.strictEqual(d["percentile"], 0.5);
    }
  });

  it("should reject request without id", () => {
    const result = validateSensorDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "positive integer");
    }
  });

  it("should reject empty request", () => {
    const result = validateSensorDataQueryRequest({}, {});
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "timeRange is required");
    }
  });
});

describe("QueryTypes validation — output data", () => {
  it("should normalize GET params and dotted timeRange query fields", () => {
    const result = validateOutputDataQueryRequest(
      { id: "10" },
      {
        "timeRange.start": "2024-01-01T00:00:00.000Z",
        "timeRange.end": "2024-01-02T00:00:00.000Z",
        limit: "200",
        aggregates: ["avg", "stddev"],
        percentile: "0.99",
      },
    );
    assert.isTrue(result.valid);
    if (result.valid) {
      const d = result.data as Record<string, unknown>;
      assert.strictEqual(d["id"], 10);
      assert.strictEqual(d["limit"], 200);
      assert.strictEqual(d["percentile"], 0.99);
      assert.deepStrictEqual(d["aggregates"], ["avg", "stddev"]);
    }
  });

  it("should validate a complete valid request", () => {
    const body = {
      timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
      downsample: "1h",
      cursor: Buffer.from("2024-01-01T12:00:00.000Z").toString("base64"),
      limit: 200,
      id: 10,
      aggregates: ["avg", "stddev"],
      percentile: 0.99,
    };
    const result = validateOutputDataQueryRequest({}, body);
    assert.isTrue(result.valid);
    if (result.valid) {
      const d = result.data as Record<string, unknown>;
      assert.strictEqual(d["id"], 10);
      assert.strictEqual(d["percentile"], 0.99);
    }
  });

  it("should reject invalid cursor", () => {
    const result = validateOutputDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        cursor: Buffer.from("invalid-date").toString("base64"),
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "invalid timestamp");
    }
  });

  it("should reject readingTypes in output request (not applicable)", () => {
    const result = validateOutputDataQueryRequest(
      {},
      {
        timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
        id: 1,
        readingTypes: ["temperature"],
      },
    );
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "Unknown fields");
      assert.include(result.errors[0], "readingTypes");
    }
  });
});

describe("QueryTypes validation — array size limits", () => {
  it("should reject readingTypes array exceeding MAX_ARRAY_SIZE", () => {
    const body = {
      timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
      id: 1,
      readingTypes: Array(MAX_ARRAY_SIZE + 1).fill("temperature"),
    };
    const result = validateSensorDataQueryRequest({}, body);
    assert.isFalse(result.valid);
    if (!result.valid) {
      assert.include(result.errors[0], "must not exceed");
    }
  });

  it("should accept readingTypes array at MAX_ARRAY_SIZE", () => {
    const body = {
      timeRange: { start: "2024-01-01T00:00:00.000Z", end: "2024-01-02T00:00:00.000Z" },
      id: 1,
      readingTypes: Array(MAX_ARRAY_SIZE).fill("temperature"),
    };
    const result = validateSensorDataQueryRequest({}, body);
    assert.isTrue(result.valid);
  });
});

describe("QueryTypes validation — output metric", () => {
  const validate = (query: Record<string, unknown>) =>
    validateOutputDataQueryRequest(
      { id: "1" },
      {
        "timeRange.start": "2024-01-01T00:00:00.000Z",
        "timeRange.end": "2024-01-02T00:00:00.000Z",
        ...query,
      },
    );

  it("leaves the metric out when it is not given", () => {
    const result = validate({});
    assert.isTrue(result.valid);
    assert.notProperty(result.valid ? result.data : {}, "metric");
  });

  it("defaults to the sum for energy and the usual aggregates for the others", () => {
    const energy = validate({ metric: "energy" });
    assert.deepInclude(energy.valid ? energy.data : {}, { metric: "energy", aggregates: ["sum"] });
    const watts = validate({ metric: "watts" });
    assert.deepInclude(watts.valid ? watts.data : {}, {
      metric: "watts",
      aggregates: DEFAULT_AGGREGATES,
    });
  });

  it("rejects an unknown metric", () => {
    for (const metric of ["power", ["watts", "volts"]]) {
      const result = validate({ metric });
      assert.deepEqual(result.valid ? [] : result.errors, [
        "metric must be one of: value, watts, volts, amps, energy",
      ]);
    }
  });

  it("rejects aggregates the metric does not have", () => {
    const energy = validate({ metric: "energy", aggregates: ["sum", "avg"] });
    assert.deepEqual(energy.valid ? [] : energy.errors, [
      "aggregates for energy must be among: sum",
    ]);
    const watts = validate({ metric: "watts", aggregates: "percentile" });
    assert.deepEqual(watts.valid ? [] : watts.errors, [
      "aggregates for watts must be among: min, max, avg, count",
    ]);
    assert.isTrue(validate({ metric: "value", aggregates: "percentile" }).valid);
  });

  it("does not accept a metric for sensors", () => {
    const result = validateSensorDataQueryRequest(
      { id: "1" },
      {
        "timeRange.start": "2024-01-01T00:00:00.000Z",
        "timeRange.end": "2024-01-02T00:00:00.000Z",
        metric: "watts",
      },
    );
    assert.isFalse(result.valid);
  });
});
