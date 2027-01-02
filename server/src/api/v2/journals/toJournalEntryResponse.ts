import {
  JournalEntry as JournalEntryResponse,
  JournalEntryWithTags,
} from "@sproot/common/api/v2/Schemas";
import { JournalEntry } from "../../../journals/JournalEntry";
import { JournalEntryTag } from "../../../journals/JournalEntryTag";
import { toJournalTagResponse } from "../tags/toJournalTagResponse";

/** Leaves out `content` when the entry was read without it. */
export function toJournalEntryResponse(entry: JournalEntry): JournalEntryResponse {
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
  entry: JournalEntry;
  tags: JournalEntryTag[];
}): JournalEntryWithTags {
  return { entry: toJournalEntryResponse(entry), tags: tags.map(toJournalTagResponse) };
}
