import { JournalEntry, JournalEntryWithTags } from "@sproot/common/api/v2/Schemas";
import { SDBJournalEntry } from "@sproot/common/database/SDBJournalEntry";
import { SDBJournalEntryTag } from "@sproot/common/database/SDBJournalEntryTag";
import { toJournalTagResponse } from "../tags/toJournalTagResponse";

/** Leaves out `content` when the entry was read without it. */
export function toJournalEntryResponse(entry: SDBJournalEntry): JournalEntry {
  return {
    id: entry.id,
    journalId: entry.journalId,
    title: entry.title,
    ...(entry.content === undefined ? {} : { content: entry.content }),
    createdAt: entry.createdAt.toISOString(),
    editedAt: entry.editedAt.toISOString(),
  };
}

export function toJournalEntryWithTagsResponse({
  entry,
  tags,
}: {
  entry: SDBJournalEntry;
  tags: SDBJournalEntryTag[];
}): JournalEntryWithTags {
  return { entry: toJournalEntryResponse(entry), tags: tags.map(toJournalTagResponse) };
}
