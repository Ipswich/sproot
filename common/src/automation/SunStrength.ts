const SECONDS_PER_DAY = 24 * 60 * 60;
const MILLISECONDS_PER_DAY = SECONDS_PER_DAY * 1000;
const DEGREES = Math.PI / 180;
/** The sine of the sun's highest and lowest declination, 23.44 degrees. */
const MAX_DECLINATION_SINE = 0.39779;
const MONTH_AND_DAY = /^(\d{2})-(\d{2})$/;

const FULL_SUN_VALUES = ["day", "year", "overhead"] as const;

/** The sun that counts as full strength: the day's highest, the year's highest there, or one straight overhead. */
type FullSun = (typeof FULL_SUN_VALUES)[number];

/**
 * How strongly the sun shines on level ground, from 0 while it is down to 1 at full strength. It follows
 * the sine of the sun's height, and leaves out the weather and the atmosphere.
 */
function sunStrength({
  latitude,
  dayOfYear,
  secondsFromNoon,
  fullSun,
}: {
  latitude: number;
  /** Days since January 1. */
  dayOfYear: number;
  /** Before or after the moment the sun is highest. */
  secondsFromNoon: number;
  fullSun: FullSun;
}): number {
  const declination = declinationOn(dayOfYear);
  const fullStrength = {
    day: noonStrength(latitude, declination),
    year: Math.max(
      noonStrength(latitude, Math.asin(MAX_DECLINATION_SINE)),
      noonStrength(latitude, -Math.asin(MAX_DECLINATION_SINE)),
      Math.abs(latitude) * DEGREES <= Math.asin(MAX_DECLINATION_SINE) ? 1 : 0,
    ),
    overhead: 1,
  }[fullSun];
  if (fullStrength <= 0) {
    return 0;
  }

  const hourAngle = (secondsFromNoon / SECONDS_PER_DAY) * 2 * Math.PI;
  const height =
    Math.sin(latitude * DEGREES) * Math.sin(declination) +
    Math.cos(latitude * DEGREES) * Math.cos(declination) * Math.cos(hourAngle);
  return Math.min(Math.max(height / fullStrength, 0), 1);
}

function noonStrength(latitude: number, declination: number): number {
  return Math.cos(latitude * DEGREES - declination);
}

/** The latitude at which the sun is overhead, in radians, to within a quarter of a degree. */
function declinationOn(dayOfYear: number): number {
  const degreesPerDay = 360 / 365.24;
  const orbit =
    degreesPerDay * (dayOfYear + 10) + 1.914 * Math.sin(degreesPerDay * (dayOfYear - 2) * DEGREES);
  return -Math.asin(MAX_DECLINATION_SINE * Math.cos(orbit * DEGREES));
}

/** Days since January 1 of a local date. */
function dayOfYearOf(date: Date): number {
  return (
    (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) -
      Date.UTC(date.getFullYear(), 0, 1)) /
    MILLISECONDS_PER_DAY
  );
}

/** Days since January 1 of a date as MM-DD, or null when there is no such date. */
function parseMonthAndDay(value: string): number | null {
  const [, month, day] = MONTH_AND_DAY.exec(value)?.map(Number) ?? [];
  if (month == null || day == null) {
    return null;
  }
  const date = new Date(2024, month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day
    ? dayOfYearOf(new Date(2023, month - 1, day))
    : null;
}

export { dayOfYearOf, FULL_SUN_VALUES, parseMonthAndDay, sunStrength };
export type { FullSun };
