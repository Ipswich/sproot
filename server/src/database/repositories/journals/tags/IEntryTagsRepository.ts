import { JournalEntryTag } from "../../../../journals/JournalEntryTag";
import { JournalEntryTagLink } from "../../../../journals/JournalEntryTagLink";

export interface IEntryTagsRepository {
  getTagsAsync(): Promise<JournalEntryTag[]>;
  addTagAsync(name: string, color: string | null): Promise<number>;
  updateTagAsync(tag: JournalEntryTag): Promise<void>;
  deleteTagAsync(id: number): Promise<void>;
  getLookupsAsync(): Promise<JournalEntryTagLink[]>;
  addLookupAsync(journalEntryId: number, tagId: number): Promise<number>;
  deleteLookupAsync(journalEntryId: number, tagId: number): Promise<void>;
}
