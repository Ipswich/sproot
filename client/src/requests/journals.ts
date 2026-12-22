import { SuccessResponse } from "@sproot/common/api/v2/Responses";
import { SDBJournal } from "@sproot/database/SDBJournal";
import { SDBJournalTag } from "@sproot/database/SDBJournalTag";
import { SDBJournalEntryTag } from "@sproot/database/SDBJournalEntryTag";
import { SDBJournalEntry } from "@sproot/database/SDBJournalEntry";
import { SERVER_URL, readDataAsync, queryBuilder } from "./api";

export async function getJournalsAsync(): Promise<
  {
    journal: SDBJournal;
    tags: SDBJournalTag[];
  }[]
> {
  const response = await fetch(`${SERVER_URL}/api/v2/journals`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching journals: ${response}`);
    return [];
  }
  const journals = await readDataAsync<
    { journal: SDBJournal; tags: SDBJournalTag[] }[] | undefined
  >(response);
  return journals ?? [];
}

export async function getJournalTagsAsync(): Promise<SDBJournalTag[]> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/journals`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching journal tags: ${response}`);
    return [];
  }
  return readDataAsync(response);
}

export async function addJournalTagAsync(
  name: string,
  color: string | null = null,
): Promise<SDBJournalTag | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/journals`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, color }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding journal tag: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournalTag;
}

export async function updateJournalTagAsync(
  tag: SDBJournalTag,
): Promise<SDBJournalTag | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/journals/${tag.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: tag.name, color: tag.color }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error updating journal tag: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournalTag;
}

export async function getJournalEntryTagsAsync(): Promise<
  SDBJournalEntryTag[]
> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/entries`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching journal entry tags: ${response}`);
    return [];
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournalEntryTag[];
}

export async function addJournalEntryTagAsync(
  name: string,
  color: string | null = null,
): Promise<SDBJournalEntryTag | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/entries`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, color }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding journal entry tag: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournalEntryTag;
}

export async function updateJournalEntryTagAsync(
  tag: SDBJournalEntryTag,
): Promise<SDBJournalEntryTag | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/entries/${tag.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: tag.name, color: tag.color }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error updating journal entry tag: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournalEntryTag;
}

export async function deleteJournalEntryTagAsync(id: number) {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/entries/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting journal entry tag: ${response}`);
  }
}

export async function deleteJournalTagAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/journals/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting journal tag: ${response}`);
  }
}

export async function addJournalAsync(
  journal: Partial<SDBJournal>,
): Promise<SDBJournal | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/journals`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(journal || {}),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding journal: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournal;
}

export async function updateJournalAsync(
  journal: SDBJournal,
): Promise<SDBJournal | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/journals/${journal.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...journal, id: undefined }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error updating journal: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournal;
}

export async function deleteJournalAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/journals/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting journal: ${response}`);
  }
}

export async function addTagToJournalEntryAsync(
  entryId: number,
  tagId: number,
): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/entries/${entryId}/tags`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tagId: String(tagId) }),
    mode: "cors",
  });
  if (!response.ok) {
    console.error(`Error adding tag to journal: ${response}`);
  }
}

export async function addTagToJournalAsync(
  journalId: number,
  tagId: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/journals/${journalId}/tags`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tagId: String(tagId) }),
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error adding tag to journal: ${response}`);
  }
}

export async function removeTagFromJournalAsync(
  journalId: number,
  tagId: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/journals/${journalId}/tags/${tagId}`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error removing tag from journal: ${response}`);
  }
}

export async function addJournalEntryAsync(
  journalId: number,
  entry: Partial<SDBJournalEntry>,
): Promise<unknown | undefined> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/journals/${journalId}/entries`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...entry }),
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error adding journal entry: ${response}`);
    return undefined;
  }
  return readDataAsync(response);
}

export async function getJournalEntryAsync(
  entryId: number,
  withContent = true,
): Promise<
  { entry: Partial<SDBJournalEntry>; tags: SDBJournalEntryTag[] } | undefined
> {
  const queryString = queryBuilder({ withContent });
  const response = await fetch(
    `${SERVER_URL}/api/v2/entries/${entryId}?${queryString}`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching journal entry: ${response}`);
    return undefined;
  }
  const entries = await readDataAsync<
    | { entry: Partial<SDBJournalEntry>; tags: SDBJournalEntryTag[] }[]
    | undefined
  >(response);
  return entries?.[0];
}

export async function getJournalEntriesAsync(
  journalId: number,
  withContent = false,
): Promise<{ entry: Partial<SDBJournalEntry>; tags: SDBJournalEntryTag[] }[]> {
  const queryString = queryBuilder({ withContent });
  const response = await fetch(
    `${SERVER_URL}/api/v2/journals/${journalId}/entries?${queryString}`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching journal entries: ${response}`);
    return [];
  }
  return readDataAsync(response);
}

export async function updateJournalEntryAsync(
  entry: Partial<SDBJournalEntry>,
): Promise<SDBJournalEntry | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/entries/${entry.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...entry, id: undefined }),
    mode: "cors",
  });
  if (!response.ok) {
    console.error(`Error updating journal entry: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournalEntry;
}

export async function deleteJournalEntryAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/entries/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
  });
  if (!response.ok) {
    console.error(`Error deleting journal entry: ${response}`);
  }
}

export async function removeTagFromJournalEntryAsync(
  entryId: number,
  tagId: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/entries/${entryId}/tags/${tagId}`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error removing tag from journal entry: ${response}`);
  }
}
