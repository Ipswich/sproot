import { describe, expect, it } from "vitest";
import {
  type DateRange,
  formatRange,
  orderRange,
  pickDays,
  pickTime,
} from "../dateRange";

const at = (day: number, hour = 0, minute = 0) =>
  new Date(2026, 2, day, hour, minute);
const NOW = new Date(2026, 2, 20, 10, 30, 45);
const RANGE: DateRange = [at(10, 8), at(12, 9)];

describe("pickDays", () => {
  it("covers whole days, up to now", () => {
    expect(pickDays(["2026-03-10", "2026-03-12"], [null, null], NOW)).toEqual([
      at(10),
      at(12, 23, 59),
    ]);
    expect(pickDays(["2026-03-20", "2026-03-20"], [null, null], NOW)).toEqual([
      at(20),
      at(20, 10, 30),
    ]);
  });

  it("keeps the times that were set", () => {
    expect(pickDays(["2026-03-01", "2026-03-02"], RANGE, NOW)).toEqual([
      at(1, 8),
      at(2, 9),
    ]);
  });

  it("can have only a start, or nothing", () => {
    expect(pickDays(["2026-03-10", null], [null, null], NOW)).toEqual([
      at(10),
      null,
    ]);
    expect(pickDays([null, null], RANGE, NOW)).toEqual([null, null]);
  });
});

describe("pickTime", () => {
  it("changes one end", () => {
    expect(pickTime(RANGE, 0, "07:05", NOW)).toEqual([at(10, 7, 5), at(12, 9)]);
    expect(pickTime(RANGE, 1, "00:00", NOW)).toEqual([at(10, 8), at(12)]);
  });

  it("does not go past now", () => {
    expect(pickTime([at(10), at(20)], 1, "11:00", NOW)[1]).toEqual(
      at(20, 10, 30),
    );
  });

  it("ignores an empty time and a missing date", () => {
    expect(pickTime(RANGE, 0, "", NOW)).toBe(RANGE);
    const started: DateRange = [at(10), null];
    expect(pickTime(started, 1, "05:00", NOW)).toBe(started);
  });
});

describe("orderRange", () => {
  it("swaps ends that are the wrong way around", () => {
    expect(orderRange([at(10, 15), at(10, 9)])).toEqual([
      at(10, 9),
      at(10, 15),
    ]);
    expect(orderRange(RANGE)).toEqual(RANGE);
    expect(orderRange([at(10), null])).toEqual([at(10), null]);
  });
});

describe("formatRange", () => {
  it("shows the parts that apply", () => {
    const all = { ignoreYear: false, withTime: true };
    expect(formatRange(RANGE, all)).toBe(
      "Mar 10, '26 8:00 AM – Mar 12, '26 9:00 AM",
    );
    expect(formatRange(RANGE, { ignoreYear: true, withTime: false })).toBe(
      "Mar 10 – Mar 12",
    );
    expect(formatRange([at(10), null], all)).toBe("Mar 10, '26 12:00 AM – ...");
    expect(formatRange([null, null], all)).toBe("");
  });
});
