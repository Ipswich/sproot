const TIMESTAMP_REGEX = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

/**
 * Formats "HH:mm" as a 12-hour time such as "8:00AM". Returns undefined when it is missing, and the
 * original string when it is not in that format.
 */
export function formatMilitaryTime(
  timeString?: string | null,
): string | undefined {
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
 * Formats a datetime-local string such as "2026-08-01T12:00" as "Aug 1, 2026 at 12:00PM". Returns
 * undefined when it is missing, and the original string when it is not a date.
 */
export function formatDateTime(
  dateTimeString?: string | null,
): string | undefined {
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
