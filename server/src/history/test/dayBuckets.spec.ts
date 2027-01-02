import { assert } from "chai";
import {
  getBucketsAround,
  getEndedDays,
  keepDaysUntil,
  parseDayCount,
  startOnTheHour,
  type DayBuckets,
} from "../dayBuckets";

const HOUR_MS = 60 * 60_000;
const NOW = new Date("2027-01-02T12:00:00Z");

const describeBuckets = ({ starts, end }: DayBuckets) =>
  [...starts, end].map((time) => time.toISOString().slice(0, 16));
const hoursOf = ({ starts, end }: DayBuckets) =>
  starts.map((start, index) => ((starts[index + 1] ?? end).getTime() - start.getTime()) / HOUR_MS);

describe("dayBuckets", () => {
  const originalTimeZone = process.env["TZ"];

  afterEach(() => {
    if (originalTimeZone === undefined) {
      delete process.env["TZ"];
    } else {
      process.env["TZ"] = originalTimeZone;
    }
  });

  describe("parseDayCount", () => {
    for (const [interval, expected] of [
      ["1 day", 1],
      ["1 days", 1],
      ["7d", 7],
      [" 30 DAYS ", 30],
      ["0 days", null],
      ["-1 day", null],
      ["24 hours", null],
      ["1 day 1 hour", null],
      ["1 month", null],
      ["99999999 days", null],
    ] as const) {
      it(`reads ${JSON.stringify(interval)} as ${expected}`, () => {
        assert.equal(parseDayCount(interval), expected);
      });
    }
  });

  describe("getEndedDays", () => {
    const getDays = (timeZone: string, start: string, end: string, now = NOW) => {
      process.env["TZ"] = timeZone;
      return getEndedDays(new Date(start), new Date(end), now);
    };

    it("includes the days that start in the range, at its ends too", () => {
      const days = getDays("America/Los_Angeles", "2026-06-01T07:00:00Z", "2026-06-03T07:00:00Z");
      assert.deepEqual(describeBuckets(days!), [
        "2026-06-01T07:00",
        "2026-06-02T07:00",
        "2026-06-03T07:00",
        "2026-06-04T07:00",
      ]);
    });

    it("leaves out a day that started before the range", () => {
      const days = getDays("America/Los_Angeles", "2026-06-01T07:00:01Z", "2026-06-02T07:00:00Z");
      assert.deepEqual(describeBuckets(days!), ["2026-06-02T07:00", "2026-06-03T07:00"]);
    });

    it("is null when no day starts in the range", () => {
      assert.isNull(getDays("America/Los_Angeles", "2026-06-01T08:00:00Z", "2026-06-02T06:59:59Z"));
    });

    for (const [timeZone, change, start, hours] of [
      ["America/Los_Angeles", "spring", "2026-03-07T08:00:00Z", [24, 23, 24]],
      ["America/Los_Angeles", "autumn", "2026-10-31T07:00:00Z", [24, 25, 24]],
      ["Australia/Lord_Howe", "spring", "2026-10-02T13:30:00Z", [24, 23.5, 24]],
      // Midnight comes twice in the Azores in autumn, and is skipped in Cairo in spring.
      ["Atlantic/Azores", "autumn", "2026-10-24T00:00:00Z", [24, 25, 24]],
      ["Africa/Cairo", "spring", "2026-04-22T22:00:00Z", [24, 23, 24]],
    ] as const) {
      it(`gives ${timeZone} days of ${hours.join(", ")} hours in ${change}`, () => {
        const end = new Date(new Date(start).getTime() + 2.5 * 24 * HOUR_MS).toISOString();
        const days = getDays(timeZone, start, end)!;
        assert.equal(days.starts[0]!.getTime(), new Date(start).getTime());
        assert.deepEqual(hoursOf(days), [...hours]);
      });
    }

    for (const [now, newest] of [
      ["2027-01-02T07:59:59Z", "2026-12-31T08:00"],
      ["2027-01-02T08:00:00Z", "2027-01-01T08:00"],
    ] as const) {
      it(`has ${newest} as its newest day at ${now}`, () => {
        const days = getDays(
          "America/Los_Angeles",
          "2026-12-30T00:00:00Z",
          "9999-12-31T23:59:59Z",
          new Date(now),
        );
        assert.equal(days!.starts.at(-1)!.toISOString().slice(0, 16), newest);
      });
    }

    it("starts in 1970 at the earliest", () => {
      const days = getDays("UTC", "0000-01-01T00:00:00Z", "1970-01-02T00:00:00Z");
      assert.deepEqual(describeBuckets(days!), [
        "1970-01-01T00:00",
        "1970-01-02T00:00",
        "1970-01-03T00:00",
      ]);
    });
  });

  describe("keepDaysUntil", () => {
    const days = {
      starts: [new Date("2026-06-01T07:00:00Z"), new Date("2026-06-02T07:00:00Z")],
      end: new Date("2026-06-03T07:00:00Z"),
    };

    for (const [time, expected] of [
      ["2026-06-03T07:00:00Z", ["2026-06-01T07:00", "2026-06-02T07:00", "2026-06-03T07:00"]],
      ["2026-06-03T06:59:59Z", ["2026-06-01T07:00", "2026-06-02T07:00"]],
      ["2026-06-02T07:00:00Z", ["2026-06-01T07:00", "2026-06-02T07:00"]],
    ] as const) {
      it(`keeps the days that end by ${time}`, () => {
        assert.deepEqual(describeBuckets(keepDaysUntil(days, new Date(time))!), [...expected]);
      });
    }

    it("is null when no day ends by then", () => {
      assert.isNull(keepDaysUntil(days, new Date("2026-06-02T06:59:59Z")));
    });
  });

  describe("getBucketsAround", () => {
    it("counts weeks from a Monday, and includes the ones the range only touches", () => {
      process.env["TZ"] = "America/Los_Angeles";
      const weeks = getBucketsAround(
        new Date("2026-06-03T12:00:00Z"),
        new Date("2026-06-08T12:00:00Z"),
        7,
        NOW,
      );
      assert.deepEqual(describeBuckets(weeks), [
        "2026-06-01T07:00",
        "2026-06-08T07:00",
        "2026-06-15T07:00",
      ]);
    });

    it("stops a day from now", () => {
      process.env["TZ"] = "UTC";
      const days = getBucketsAround(NOW, new Date("9999-12-31T00:00:00Z"), 1, NOW);
      assert.deepEqual(describeBuckets(days), [
        "2027-01-02T00:00",
        "2027-01-03T00:00",
        "2027-01-04T00:00",
      ]);
    });
  });

  for (const [timeZone, expected] of [
    ["America/Los_Angeles", true],
    ["Asia/Kolkata", false],
    ["Asia/Kathmandu", false],
    ["Australia/Lord_Howe", false],
  ] as const) {
    it(`says whether days start on the hour in ${timeZone}: ${expected}`, () => {
      process.env["TZ"] = timeZone;
      const days = getEndedDays(
        new Date("2026-01-01T00:00:00Z"),
        new Date("2026-12-01T00:00:00Z"),
        NOW,
      );
      assert.equal(startOnTheHour(days!), expected);
    });
  }
});
