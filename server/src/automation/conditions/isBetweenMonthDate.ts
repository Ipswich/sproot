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
export function isBetweenMonthDate(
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
