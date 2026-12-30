import { formatDateForDisplay } from "@sproot/common/utility/DisplayFormats";
import type { MergedChartData } from "../../requests/chartDataPagination";
import { buildChartTimeline } from "../../requests/chartDataTypes";
import type {
  Aggregate,
  OutputDataQueryResponse,
} from "../../requests/queryTypes";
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

export function buildPowerPoints(
  data: PowerData | null,
  lines: PowerLine[],
  aggregate: Aggregate,
  range: { start: Date; end: Date; downsample: string; bucketMs: number },
): PowerPoint[] {
  const values = indexValues(data, aggregate);
  return buildChartTimeline(range.start, range.end, range.downsample).map(
    ({ name, rawTimestamp }) => {
      const start = new Date(rawTimestamp!).getTime();
      const point: PowerPoint = { name, start, end: start + range.bucketMs };
      for (const { id } of lines) {
        const value = values.get(id)?.get(start);
        if (value != null) {
          point[lineKey(id)] = value;
        }
      }
      return point;
    },
  );
}

function startOfDay(time: number): number {
  return new Date(time).setHours(0, 0, 0, 0);
}

/** Bars of energy by hour, or by day in the browser's time zone, from hourly values. */
export function buildEnergyPoints(
  data: PowerData | null,
  lines: PowerLine[],
  range: { start: Date; end: Date },
  isDaily: boolean,
): PowerPoint[] {
  const hours = buildPowerPoints(data, lines, "sum", {
    ...range,
    downsample: "1h",
    bucketMs: HOUR_MS,
  }).filter(({ start }) => start < range.end.getTime());
  if (!isDaily) {
    return hours;
  }

  const days = new Map<number, PowerPoint>();
  for (const hour of hours) {
    const dayStart = startOfDay(hour.start);
    const day = days.get(dayStart) ?? {
      name: formatDateForDisplay(new Date(dayStart)).split(" ")[0]!,
      start: hour.start,
      end: hour.end,
    };
    day.end = hour.end;
    for (const { id } of lines) {
      const key = lineKey(id);
      if (hour[key] !== undefined) {
        day[key] = Number(day[key] ?? 0) + Number(hour[key]);
      }
    }
    days.set(dayStart, day);
  }
  return [...days.values()];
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
