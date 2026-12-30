const TIMESTAMP_REGEX = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

/**
 * Includes start time, excludes end time.
 */
function isBetweenTimeStamp(
  startTime?: string | null,
  endTime?: string | null,
  now: Date = new Date(),
): boolean {
  if (!startTime || !endTime) {
    return false;
  }
  if (!startTime.match(TIMESTAMP_REGEX) || !endTime.match(TIMESTAMP_REGEX)) {
    return false;
  }
  const [startH, startM] = startTime.split(":").map(Number);
  const [endH, endM] = endTime.split(":").map(Number);

  const startMinutes = startH! * 60 + startM!;
  const endMinutes = endH! * 60 + endM!;

  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  if (startMinutes <= endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  } else {
    // Wraparound case: e.g. 23:00 to 05:00
    return currentMinutes >= startMinutes || currentMinutes < endMinutes;
  }
}

/**
 * Formats "HH:mm" as a 12-hour time such as "8:00AM". Returns undefined when it is missing, and the
 * original string when it is not in that format.
 */
function formatMilitaryTime(timeString?: string | null): string | undefined {
  if (!timeString) {
    return undefined;
  }
  const parts = timeString.split(":");
  if (parts.length !== 2 || !TIMESTAMP_REGEX.test(timeString)) {
    return timeString;
  }
  const hh = parseInt(parts[0]!, 10);
  let mm = parts[1] ?? "00";
  mm = mm.padStart(2, "0");
  if (
    isNaN(hh) ||
    hh < 0 ||
    hh > 23 ||
    isNaN(parseInt(mm)) ||
    parseInt(mm) < 0 ||
    parseInt(mm) > 59
  ) {
    return timeString;
  }
  const period = hh >= 12 ? "PM" : "AM";
  let h12 = hh % 12;
  if (h12 === 0) {
    h12 = 12;
  }
  return `${h12}:${mm}${period}`;
}

/**
 * Normalize a month and day to a canonical year for comparison. The year is set to 2001.
 * This is used to compare month and day values without worrying about leap years or the actual year.
 */
function normalize(month: number, day: number): Date {
  if (month === 2 && day === 29) {
    new Date(2001, month - 1, 28);
  }
  return new Date(2001, month - 1, day);
}

/**
 * Includes start date and end date.
 */
function isBetweenMonthDate(
  startMonth: number,
  startDate: number,
  endMonth: number,
  endDate: number,
  now: Date = new Date(),
): boolean {
  const current = normalize(now.getMonth() + 1, now.getDate());
  const start = normalize(startMonth, startDate);
  const end = normalize(endMonth, endDate);

  if (start <= end) {
    // Normal range (e.g. Mar 1 → Dec 31)
    return current >= start && current <= end;
  } else {
    // Wraparound range (e.g. Oct 15 → Feb 20)
    return current >= start || current <= end;
  }
}

/**
 * Formats a datetime-local string such as "2026-08-01T12:00" as "Aug 1, 2026 at 12:00PM". Returns
 * undefined when it is missing, and the original string when it is not a date.
 */
function formatDateTime(dateTimeString?: string | null): string | undefined {
  if (!dateTimeString) {
    return undefined;
  }
  const date = new Date(dateTimeString);
  if (Number.isNaN(date.getTime())) {
    return dateTimeString;
  }
  const datePart = date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const timePart = formatMilitaryTime(
    `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`,
  );
  return `${datePart} at ${timePart}`;
}

export { isBetweenTimeStamp, isBetweenMonthDate, formatMilitaryTime, formatDateTime };
