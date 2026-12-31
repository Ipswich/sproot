import knex from "knex";
import {
  buildOutputRawQuery,
  buildSensorRawQuery,
  parseIntervalToMinutes,
} from "../rawDataQueryHelpers";
import { assert } from "chai";

describe("parseIntervalToMinutes", () => {
  it("parses '1m' to 1", () => {
    assert.equal(parseIntervalToMinutes("1m"), 1);
  });

  it("parses '15m' to 15", () => {
    assert.equal(parseIntervalToMinutes("15m"), 15);
  });

  it("parses '1h' to 60", () => {
    assert.equal(parseIntervalToMinutes("1h"), 60);
  });

  it("parses '4h' to 240", () => {
    assert.equal(parseIntervalToMinutes("4h"), 240);
  });

  it("parses '1d' to 1440", () => {
    assert.equal(parseIntervalToMinutes("1d"), 1440);
  });

  it("parses '15 minutes' to 15", () => {
    assert.equal(parseIntervalToMinutes("15 minutes"), 15);
  });

  it("parses '1 hour' to 60", () => {
    assert.equal(parseIntervalToMinutes("1 hour"), 60);
  });

  it("parses '4 hours' to 240", () => {
    assert.equal(parseIntervalToMinutes("4 hours"), 240);
  });

  it("parses '1 day' to 1440", () => {
    assert.equal(parseIntervalToMinutes("1 day"), 1440);
  });

  it("parses bare numbers as minutes", () => {
    assert.equal(parseIntervalToMinutes("30"), 30);
  });

  it("throws on empty string", () => {
    assert.throw(() => parseIntervalToMinutes(""), /Unable to parse interval/);
  });

  it("throws on invalid string", () => {
    assert.throw(() => parseIntervalToMinutes("asdf"), /Unable to parse interval/);
  });

  it("handles case-insensitive units", () => {
    assert.equal(parseIntervalToMinutes("15 MINUTES"), 15);
    assert.equal(parseIntervalToMinutes("1 HOUR"), 60);
    assert.equal(parseIntervalToMinutes("1 DAY"), 1440);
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
      const { sql, bindings } = buildQuery(connection, interval, noFilter, 10).toSQL();

      assert.include(sql, 'time_bucket(?::interval, "logTime") AS bucket');
      assert.notInclude(sql, "SELECT 1");
      assert.deepEqual(bindings, [interval, 0.5, 11]);
    });

    it(`${name} uses the requested percentile`, () => {
      const query = buildQuery(connection, "15 minutes", noFilter, 10, 0.95);

      assert.deepEqual(query.toSQL().bindings, ["15 minutes", 0.95, 11]);
    });
  }
});
