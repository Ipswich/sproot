import type { SDBJournal } from "@sproot/common/database/SDBJournal";
import type { SDBJournalEntry } from "@sproot/common/database/SDBJournalEntry";
import { queryOptions } from "@tanstack/react-query";
import { requestAsync } from "./api";

/** A tag of a journal or of an entry. */
export interface JournalTag {
  id: number;
  name: string;
  color: string | null;
}

export interface JournalWithTags {
  journal: SDBJournal;
  tags: JournalTag[];
}

export interface EntryWithTags {
  entry: SDBJournalEntry;
  tags: JournalTag[];
}

export type JournalValues = Pick<
  SDBJournal,
  "title" | "description" | "icon" | "color" | "archived"
>;

export interface EntryValues {
  title: string | null;
  content: string;
}

/** The start of the key of every query below. Tags and journals show each other's data, so they reload together. */
export const JOURNALS_KEY = ["journals"];

export const journalsQuery = queryOptions({
  queryKey: [...JOURNALS_KEY, "list"],
  queryFn: () =>
    requestAsync<JournalWithTags[]>(
      "GET",
      "/journals",
      "Error fetching the journals",
    ),
});

/** The entries of a journal, without their content. */
export const journalEntriesQuery = (journalId: number) =>
  queryOptions({
    queryKey: [...JOURNALS_KEY, "entries", journalId],
    queryFn: () =>
      requestAsync<EntryWithTags[]>(
        "GET",
        `/journals/${journalId}/entries?withContent=false`,
        "Error fetching the journal entries",
      ),
  });

export const journalEntryQuery = (entryId: number) =>
  queryOptions({
    queryKey: [...JOURNALS_KEY, "entry", entryId],
    queryFn: async () => {
      const [entry] = await requestAsync<EntryWithTags[]>(
        "GET",
        `/entries/${entryId}?withContent=true`,
        "Error fetching the journal entry",
      );
      return entry ?? null;
    },
  });

/** Creates a journal, or updates the one with the ID, and returns its ID. */
export async function saveJournalAsync(
  id: number | undefined,
  values: JournalValues,
): Promise<number> {
  if (id !== undefined) {
    await requestAsync(
      "PATCH",
      `/journals/${id}`,
      "Error updating the journal",
      values,
    );
    return id;
  }
  const created = await requestAsync<SDBJournal>(
    "POST",
    "/journals",
    "Error adding the journal",
    values,
  );
  return created.id;
}

export async function deleteJournalAsync(id: number): Promise<void> {
  await requestAsync("DELETE", `/journals/${id}`, "Error deleting the journal");
}

/** Adds an entry to a journal, or updates the one with the ID, and returns its ID. */
export async function saveJournalEntryAsync(
  journalId: number,
  id: number | undefined,
  values: EntryValues,
): Promise<number> {
  if (id !== undefined) {
    await requestAsync(
      "PATCH",
      `/entries/${id}`,
      "Error updating the entry",
      values,
    );
    return id;
  }
  const created = await requestAsync<SDBJournalEntry>(
    "POST",
    `/journals/${journalId}/entries`,
    "Error adding the entry",
    values,
  );
  return created.id;
}

export async function deleteJournalEntryAsync(id: number): Promise<void> {
  await requestAsync("DELETE", `/entries/${id}`, "Error deleting the entry");
}

/** The tags for journals and those for entries are separate, but work the same. */
export type TagKind = "journals" | "entries";

export const tagsQuery = (kind: TagKind) =>
  queryOptions({
    queryKey: [...JOURNALS_KEY, "tags", kind],
    queryFn: () =>
      requestAsync<JournalTag[]>(
        "GET",
        `/tags/${kind}`,
        "Error fetching the tags",
      ),
  });

export async function addTagAsync(
  kind: TagKind,
  tag: Omit<JournalTag, "id">,
): Promise<void> {
  await requestAsync("POST", `/tags/${kind}`, "Error adding the tag", tag);
}

export async function updateTagAsync(
  kind: TagKind,
  { id, name, color }: JournalTag,
): Promise<void> {
  await requestAsync("PATCH", `/tags/${kind}/${id}`, "Error updating the tag", {
    name,
    color,
  });
}

export async function deleteTagAsync(kind: TagKind, id: number): Promise<void> {
  await requestAsync("DELETE", `/tags/${kind}/${id}`, "Error deleting the tag");
}

/** Gives a journal or an entry the selected tags, by adding and removing those that differ from the current ones. */
export async function setTagsAsync(
  kind: TagKind,
  id: number,
  currentIds: number[],
  selectedIds: number[],
): Promise<void> {
  const path = `/${kind}/${id}/tags`;
  const added = selectedIds.filter((tagId) => !currentIds.includes(tagId));
  const removed = currentIds.filter((tagId) => !selectedIds.includes(tagId));

  await Promise.all([
    ...added.map((tagId) =>
      requestAsync("PUT", path, "Error adding a tag", {
        tagId: String(tagId),
      }),
    ),
    ...removed.map((tagId) =>
      requestAsync("DELETE", `${path}/${tagId}`, "Error removing a tag"),
    ),
  ]);
}
