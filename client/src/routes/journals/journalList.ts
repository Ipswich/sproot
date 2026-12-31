import type {
  JournalEntryWithTags,
  JournalWithTags,
} from "@sproot/common/api/v2/Schemas";
import type { DateRange } from "../../components/dateRange";
import { NAME_SORT, type Sort, type SortOption } from "../common/sort";

/** Stands for the archived journals in a selection of tags. */
export const ARCHIVED_TAG = { id: -1, name: "Archived", color: "gray" };

export const JOURNAL_SORTS = [
  NAME_SORT,
  { value: "editedAt", label: "Edited", startWith: "desc" },
  { value: "archivedAt", label: "Archived", startWith: "desc" },
] as const satisfies SortOption[];
export type JournalSort = Sort<(typeof JOURNAL_SORTS)[number]["value"]>;

export const ENTRY_SORTS = [
  NAME_SORT,
  { value: "createdAt", label: "Created", startWith: "desc" },
] as const satisfies SortOption[];
export type EntrySort = Sort<(typeof ENTRY_SORTS)[number]["value"]>;

/** Returns a sorted copy, with the items that have no value last in both directions. */
function sortByValue<T>(
  items: T[],
  direction: Sort["direction"],
  getValue: (item: T) => string | number | null,
): T[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...items].sort((left, right) => {
    const [a, b] = [getValue(left), getValue(right)];
    if (a === null || b === null) {
      return Number(a === null) - Number(b === null);
    }
    return (
      sign *
      (typeof a === "number" && typeof b === "number"
        ? a - b
        : String(a).localeCompare(String(b), undefined, {
            sensitivity: "base",
          }))
    );
  });
}

const toTime = (date: string | null) =>
  date === null ? null : new Date(date).getTime();

export function sortJournals(
  journals: JournalWithTags[],
  { by, direction }: JournalSort,
): JournalWithTags[] {
  return sortByValue(journals, direction, ({ journal }) =>
    by === "name" ? journal.title : toTime(journal[by]),
  );
}

export function sortEntries(
  entries: JournalEntryWithTags[],
  { by, direction }: EntrySort,
): JournalEntryWithTags[] {
  return sortByValue(entries, direction, ({ entry }) =>
    by === "name" ? entry.title : toTime(entry.createdAt),
  );
}

/** The journals with any of the selected tags, or all of them when none is selected. */
export function filterJournals(
  journals: JournalWithTags[],
  selectedIds: number[],
): JournalWithTags[] {
  return journals.filter(
    ({ journal, tags }) =>
      selectedIds.length === 0 ||
      (journal.archived && selectedIds.includes(ARCHIVED_TAG.id)) ||
      tags.some(({ id }) => selectedIds.includes(id)),
  );
}

const dayOfYear = (date: Date) => date.getMonth() * 100 + date.getDate();
const day = (date: Date) => date.getFullYear() * 10000 + dayOfYear(date);

/**
 * Whether a date is on one of the days of a range. A range without an end is a single day. When the year is ignored,
 * a range can continue past the end of the year.
 */
export function isInDateRange(
  date: Date,
  [start, end]: DateRange,
  ignoreYear: boolean,
): boolean {
  if (!start) {
    return true;
  }
  const toNumber = ignoreYear ? dayOfYear : day;
  const [value, first, last] = [date, start, end ?? start].map(toNumber) as [
    number,
    number,
    number,
  ];
  return first <= last
    ? value >= first && value <= last
    : value >= first || value <= last;
}

/** The entries in the date range with any of the selected tags, or with any tags when none is selected. */
export function filterEntries(
  entries: JournalEntryWithTags[],
  selectedIds: number[],
  dateRange: DateRange,
  ignoreYear: boolean,
): JournalEntryWithTags[] {
  return entries.filter(
    ({ entry, tags }) =>
      (selectedIds.length === 0 ||
        tags.some(({ id }) => selectedIds.includes(id))) &&
      isInDateRange(new Date(entry.createdAt), dateRange, ignoreYear),
  );
}
