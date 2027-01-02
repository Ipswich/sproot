import type {
  Aggregate,
  OutputDataQueryResponse,
} from "@sproot/common/api/v2/Schemas";
import {
  formatMonthAndDay,
  getBucketEnd,
  getBucketStart,
} from "../../requests/chartBuckets";
import type { MergedChartData } from "../../requests/chartDataPagination";
import { buildChartTimeline } from "../../requests/chartDataTypes";
import type { PowerLine } from "./powerLines";

type PowerData = MergedChartData<OutputDataQueryResponse["data"]>;

const HOUR_MS = 60 * 60_000;
const DAILY_ENERGY_FROM_MS = 72 * HOUR_MS;

export const ENERGY_DOWNSAMPLE_OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "1h", label: "1 hour" },
  { value: "1d", label: "1 day" },
];

export interface PowerPoint {
  name: string;
  start: number;
  end: number;
  [lineKey: string]: number | string;
}

export function lineKey(id: number) {
  return `output-${id}`;
}

export function isEnergyDaily(downsample: string, rangeMs: number): boolean {
  return downsample === "auto"
    ? rangeMs > DAILY_ENERGY_FROM_MS
    : downsample === "1d";
}

/** The recorded values by time, for each line. */
function indexValues(data: PowerData | null, aggregate: Aggregate) {
  const times =
    data?.xAxis.values.map((value) => new Date(value).getTime()) ?? [];
  return new Map(
    data?.data.flatMap((entry) =>
      entry
        ? [
            [
              Number(entry.id),
              new Map(
                times.map((time, index) => [
                  time,
                  entry.statistics[aggregate]?.[index] ?? null,
                ]),
              ),
            ] as const,
          ]
        : [],
    ),
  );
}

export interface PowerRange {
  start: Date;
  end: Date;
  /** The interval between the recorded values. */
  downsample: string;
  /** The time zone that days follow. */
  timeZone: string;
}

export function buildPowerPoints(
  data: PowerData | null,
  lines: PowerLine[],
  aggregate: Aggregate,
  range: PowerRange,
): PowerPoint[] {
  const values = indexValues(data, aggregate);
  return buildChartTimeline(
    range.start,
    range.end,
    range.downsample,
    range.timeZone,
  ).map(({ name, rawTimestamp, endTimestamp }) => {
    const start = new Date(rawTimestamp!).getTime();
    const point: PowerPoint = {
      name,
      start,
      end: new Date(endTimestamp!).getTime(),
    };
    for (const { id } of lines) {
      const value = values.get(id)?.get(start);
      if (value != null) {
        point[lineKey(id)] = value;
      }
    }
    return point;
  });
}

/** Bars of energy for each value, or added up by day. */
export function buildEnergyPoints(
  data: PowerData | null,
  lines: PowerLine[],
  range: PowerRange,
  isDaily: boolean,
): PowerPoint[] {
  const points = buildPowerPoints(data, lines, "sum", range).filter(
    ({ start }) => start < range.end.getTime(),
  );
  if (!isDaily) {
    return points;
  }

  const days: PowerPoint[] = [];
  let nextDayStart = -Infinity;
  for (const point of points) {
    // Working out a day is slow, so this is done once for each day and not for each value.
    if (point.start >= nextDayStart) {
      const dayStart = getBucketStart(
        new Date(point.start),
        "1d",
        range.timeZone,
      );
      nextDayStart = getBucketEnd(dayStart, "1d", range.timeZone).getTime();
      days.push({
        name: formatMonthAndDay(dayStart, range.timeZone),
        start: point.start,
        end: point.end,
      });
    }
    const day = days.at(-1)!;
    day.end = point.end;
    for (const { id } of lines) {
      const key = lineKey(id);
      if (point[key] !== undefined) {
        day[key] = Number(day[key] ?? 0) + Number(point[key]);
      }
    }
  }
  return days;
}

/** The energy of each line of the list, without the lines that have none recorded. */
export function sumEnergy(
  points: PowerPoint[],
  lines: PowerLine[],
): Map<number, number> {
  const totals = new Map<number, number>();
  for (const { id } of lines) {
    for (const point of points) {
      const value = point[lineKey(id)];
      if (value !== undefined) {
        totals.set(id, (totals.get(id) ?? 0) + Number(value));
      }
    }
  }
  return totals;
}
