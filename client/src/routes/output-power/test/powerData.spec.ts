import { describe, expect, it } from "vitest";
import {
  buildEnergyPoints,
  buildPowerPoints,
  isEnergyDaily,
  lineKey,
  sumEnergy,
} from "../powerData";
import type { PowerLine } from "../powerLines";

const HOUR_MS = 60 * 60_000;
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const LINES: PowerLine[] = [
  { id: 1, name: "Left", color: "red" },
  { id: 2, name: "Right", color: "blue" },
  { id: 3, name: "Pump", color: "teal" },
];

/** Values by output, for the hours from a time on. */
function hourly(start: Date, values: Record<number, (number | null)[]>) {
  const count = Math.max(...Object.values(values).map(({ length }) => length));
  return {
    xAxis: {
      field: "logTime",
      values: Array.from({ length: count }, (_, hour) =>
        new Date(start.getTime() + hour * HOUR_MS).toISOString(),
      ),
    },
    data: Object.entries(values).map(([id, sum]) => ({
      id: Number(id),
      name: "",
      units: "kWh",
      statistics: { sum },
    })),
  };
}

describe("buildPowerPoints", () => {
  it("leaves out the values that are missing, and keeps zeros", () => {
    const start = new Date(2026, 5, 10, 6);
    const points = buildPowerPoints(
      hourly(start, { 1: [5, null, 0] }),
      LINES,
      "sum",
      {
        start,
        end: new Date(start.getTime() + 2 * HOUR_MS),
        downsample: "1h",
        timeZone: TIME_ZONE,
      },
    );
    expect(points.map((point) => point[lineKey(1)])).toEqual([5, undefined, 0]);
  });
});

describe("buildEnergyPoints", () => {
  it("leaves out the hour that starts when the range ends", () => {
    const start = new Date(2026, 5, 10);
    const end = new Date(start.getTime() + 2 * HOUR_MS);
    const points = buildEnergyPoints(
      hourly(start, { 3: [1, 1, 1] }),
      LINES,
      { start, end, downsample: "1h", timeZone: TIME_ZONE },
      false,
    );
    expect(points).toHaveLength(2);
    expect(points[1]!.end).toBe(end.getTime());
  });

  it("adds up the hours of each local day", () => {
    const start = new Date(2026, 5, 10, 22);
    const points = buildEnergyPoints(
      hourly(start, { 1: [1, 2, 4, null, 8], 3: [null, null, 1, 1, 1] }),
      LINES,
      {
        start,
        end: new Date(start.getTime() + 5 * HOUR_MS),
        downsample: "1h",
        timeZone: TIME_ZONE,
      },
      true,
    );
    const midnight = new Date(2026, 5, 11).getTime();
    expect(points).toEqual([
      {
        name: "6/10",
        start: start.getTime(),
        end: midnight,
        [lineKey(1)]: 3,
      },
      {
        name: "6/11",
        start: midnight,
        end: midnight + 3 * HOUR_MS,
        [lineKey(1)]: 12,
        [lineKey(3)]: 3,
      },
    ]);
  });

  it.each([
    ["America/Los_Angeles", "1h", "2026-03-20T06:00:00Z", ["3/19", "3/20"]],
    ["Asia/Kolkata", "5m", "2026-03-20T18:25:00Z", ["3/20", "3/21"]],
  ])(
    "splits %s days at the server's midnight, and names them by its dates",
    (timeZone, downsample, first, names) => {
      const start = new Date(first);
      const stepMs = downsample === "1h" ? HOUR_MS : 5 * 60_000;
      const time = (step: number) => new Date(start.getTime() + step * stepMs);
      const points = buildEnergyPoints(
        {
          ...hourly(start, { 1: [1, 2, 4] }),
          xAxis: {
            field: "time",
            values: [0, 1, 2].map((step) => time(step).toISOString()),
          },
        },
        LINES,
        { start, end: time(3), downsample, timeZone },
        true,
      );
      expect(points).toEqual([
        {
          name: names[0],
          start: start.getTime(),
          end: time(1).getTime(),
          [lineKey(1)]: 1,
        },
        {
          name: names[1],
          start: time(1).getTime(),
          end: time(3).getTime(),
          [lineKey(1)]: 6,
        },
      ]);
    },
  );

  it("gives empty bars while there is no data", () => {
    const start = new Date(2026, 5, 10);
    const points = buildEnergyPoints(
      null,
      LINES,
      {
        start,
        end: new Date(start.getTime() + HOUR_MS),
        downsample: "1h",
        timeZone: TIME_ZONE,
      },
      false,
    );
    expect(sumEnergy(points, LINES).size).toBe(0);
  });
});

it("adds up the energy of each line", () => {
  const points = [
    { name: "a", start: 0, end: 1, "output-1": 1, "output-2": 2 },
    { name: "b", start: 1, end: 2, "output-1": 4 },
  ];
  expect([...sumEnergy(points, LINES)]).toEqual([
    [1, 5],
    [2, 2],
  ]);
});

it.each([
  ["auto", 72, false],
  ["auto", 73, true],
  ["1h", 500, false],
  ["1d", 1, true],
])("draws %s bars over %i hours by day: %s", (downsample, hours, expected) => {
  expect(isEnergyDaily(downsample, hours * HOUR_MS)).toBe(expected);
});
