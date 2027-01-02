import { convertCelsiusToFahrenheit } from "@sproot/common/utility/DisplayFormats";
import { formatDateForDisplay } from "../utils/displayFormats";
import { Units } from "@sproot/common/sensors/ReadingType";
import { getBucketEnd, getBucketStart } from "./chartBuckets";

export type DataPoint = {
  name: string;
  rawTimestamp?: string;
  endTimestamp?: string;
  units?: string;
  [key: string]: number | string | undefined;
};

export type DataSeries = DataPoint[];

export type ChartSeries = {
  id: number;
  name: string;
  color: string;
};

export function getChartIntervalMs(chartInterval: string): number {
  const hours = chartInterval === "0" ? 168 : parseInt(chartInterval, 10) || 24;
  return hours * 60 * 60 * 1000;
}

export function scalePercentile(value: number): number {
  return Math.min(1, Math.max(0, value / 100));
}

/** A point for every bucket that starts in the range, with its end. */
export function buildChartTimeline(
  start: Date,
  end: Date,
  downsample: string,
  timeZone: string,
): DataSeries {
  const timeline: DataSeries = [];
  let bucket = getBucketStart(start, downsample, timeZone);
  while (bucket <= end) {
    const bucketEnd = getBucketEnd(bucket, downsample, timeZone);
    if (bucket >= start) {
      timeline.push({
        name: formatDateForDisplay(bucket),
        rawTimestamp: bucket.toISOString(),
        endTimestamp: bucketEnd.toISOString(),
      });
    }
    bucket = bucketEnd;
  }
  return timeline;
}

export function mergeDataIntoTimeline(
  timeline: DataSeries,
  values: DataSeries,
): DataSeries {
  if (timeline.length === 0) {
    return values;
  }

  const valuesByName = new Map(
    values.map((dataPoint) => [dataPoint.name, dataPoint]),
  );
  return timeline.map((timelinePoint) => ({
    ...timelinePoint,
    ...(valuesByName.get(timelinePoint.name) ?? {}),
  }));
}

export function convertTemperatureSeries(
  dataSeries: DataSeries,
  useFahrenheit: boolean,
): DataSeries {
  if (!useFahrenheit) {
    return dataSeries.map((dataPoint) => ({
      ...dataPoint,
      units: Units.temperature,
    }));
  }

  return dataSeries.map((dataPoint) => {
    const convertedPoint: DataPoint = { ...dataPoint };
    convertedPoint.units = "\u00b0F";

    for (const [key, value] of Object.entries(dataPoint)) {
      if (key === "name" || key === "units" || typeof value !== "number") {
        continue;
      }

      convertedPoint[key] = convertCelsiusToFahrenheit(value) ?? value;
    }

    return convertedPoint;
  });
}
