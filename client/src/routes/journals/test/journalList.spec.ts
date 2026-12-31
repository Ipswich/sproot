import type { JournalWithTags } from "@sproot/common/api/v2/Schemas";
import { describe, expect, it } from "vitest";
import {
  ARCHIVED_TAG,
  filterEntries,
  filterJournals,
  isInDateRange,
  sortEntries,
  sortJournals,
} from "../journalList";
import { HERBS, makeEntry, makeJournal, TREES } from "./journalFixtures";

const JOURNALS = [
  { journal: makeJournal({ id: 1, title: "basil" }), tags: [HERBS] },
  {
    journal: makeJournal({
      id: 2,
      title: "Apple",
      archived: true,
      archivedAt: "2026-02-01T00:00:00Z",
    }),
    tags: [TREES],
  },
  { journal: makeJournal({ id: 3, title: "Cactus" }), tags: [] },
];
const ids = (journals: JournalWithTags[]) =>
  journals.map(({ journal }) => journal.id);

describe("sortJournals", () => {
  it("ignores case when sorting by name", () => {
    expect(
      ids(sortJournals(JOURNALS, { by: "name", direction: "asc" })),
    ).toEqual([2, 1, 3]);
    expect(
      ids(sortJournals(JOURNALS, { by: "name", direction: "desc" })),
    ).toEqual([3, 1, 2]);
  });

  it.each(["asc", "desc"] as const)(
    "puts journals without the date last, %s",
    (direction) => {
      expect(
        ids(sortJournals(JOURNALS, { by: "archivedAt", direction })),
      ).toEqual([2, 1, 3]);
    },
  );
});

describe("sortEntries", () => {
  it("puts entries without a title last", () => {
    const entries = [null, "b", "a"].map((title, id) => ({
      entry: makeEntry({ id, title }),
      tags: [],
    }));
    expect(
      sortEntries(entries, { by: "name", direction: "desc" }).map(
        ({ entry }) => entry.title,
      ),
    ).toEqual(["b", "a", null]);
  });
});

describe("filterJournals", () => {
  it.each([
    [[], [1, 2, 3]],
    [[HERBS.id], [1]],
    [
      [HERBS.id, ARCHIVED_TAG.id],
      [1, 2],
    ],
    [[99], []],
  ])("with tags %j shows %j", (selected, expected) => {
    expect(ids(filterJournals(JOURNALS, selected))).toEqual(expected);
  });
});

describe("isInDateRange", () => {
  const march = (day: number, year = 2026) => new Date(year, 2, day, 15);

  it("covers whole days", () => {
    const range = [march(10), march(12)] as [Date, Date];
    expect(isInDateRange(new Date(2026, 2, 10), range, false)).toBe(true);
    expect(isInDateRange(new Date(2026, 2, 12, 23, 59), range, false)).toBe(
      true,
    );
    expect(isInDateRange(march(13), range, false)).toBe(false);
  });

  it("is one day without an end, and everything without a start", () => {
    expect(isInDateRange(march(10), [march(10), null], false)).toBe(true);
    expect(isInDateRange(march(11), [march(10), null], false)).toBe(false);
    expect(isInDateRange(march(11), [null, null], false)).toBe(true);
  });

  it("matches the days of other years when the year is ignored", () => {
    const range = [march(10), march(12)] as [Date, Date];
    expect(isInDateRange(march(11, 2020), range, false)).toBe(false);
    expect(isInDateRange(march(11, 2020), range, true)).toBe(true);
  });

  it("can continue past the end of the year", () => {
    const range = [new Date(2025, 11, 20), new Date(2026, 0, 5)] as [
      Date,
      Date,
    ];
    expect(isInDateRange(new Date(2020, 0, 2), range, true)).toBe(true);
    expect(isInDateRange(new Date(2020, 11, 25), range, true)).toBe(true);
    expect(isInDateRange(march(1), range, true)).toBe(false);
  });
});

describe("filterEntries", () => {
  it("needs both a tag and the date", () => {
    const entries = [
      { entry: makeEntry({ id: 1 }), tags: [HERBS] },
      { entry: makeEntry({ id: 2 }), tags: [] },
      {
        entry: makeEntry({ id: 3, createdAt: "2026-05-01T12:00:00Z" }),
        tags: [HERBS],
      },
    ];
    const filtered = filterEntries(
      entries,
      [HERBS.id],
      [new Date(2026, 2, 1), new Date(2026, 2, 31)],
      false,
    );
    expect(filtered.map(({ entry }) => entry.id)).toEqual([1]);
  });
});
