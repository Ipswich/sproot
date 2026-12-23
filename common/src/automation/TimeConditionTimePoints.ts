export const DYNAMIC_TIME_POINT_LABELS = {
  sunrise: "Sunrise",
  sunriseEnd: "Sunrise End",
  goldenHourEnd: "Golden Hour End",
  solarNoon: "Solar Noon",
  goldenHour: "Golden Hour",
  sunsetStart: "Sunset Start",
  sunset: "Sunset",
  dusk: "Dusk",
  nauticalDusk: "Nautical Dusk",
  night: "Night",
  nadir: "Nadir",
  nightEnd: "Night End",
  nauticalDawn: "Nautical Dawn",
  dawn: "Dawn",
  moonrise: "Moonrise",
  moonset: "Moonset",
} as const;

export type DynamicTimePoint = keyof typeof DYNAMIC_TIME_POINT_LABELS;

export const DYNAMIC_TIME_POINT_VALUES = Object.keys(
  DYNAMIC_TIME_POINT_LABELS,
) as DynamicTimePoint[];

export function isDynamicTimePoint(value: string): value is DynamicTimePoint {
  return Object.hasOwn(DYNAMIC_TIME_POINT_LABELS, value);
}

/** Seconds after local midnight at which each event falls on a day; null or absent when it does not. */
export type EventTimes = Partial<Record<DynamicTimePoint, number | null>>;

/** Seconds after local midnight. */
export function toSecondsOfDay(date: Date): number {
  return (
    date.getHours() * 3600 +
    date.getMinutes() * 60 +
    date.getSeconds() +
    date.getMilliseconds() / 1000
  );
}

/** SunCalc takes the day from the UTC part of a date, so this gives it noon UTC of the local day. */
export function toAstronomicalReferenceDate(localDate: Date): Date {
  return new Date(Date.UTC(localDate.getFullYear(), localDate.getMonth(), localDate.getDate(), 12));
}

export function getDynamicTimePointLabel(value: string | null | undefined): string | null {
  if (!value || !isDynamicTimePoint(value)) {
    return null;
  }

  return DYNAMIC_TIME_POINT_LABELS[value];
}
