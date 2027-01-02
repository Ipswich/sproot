import { JournalEntryTag } from "../../../../journals/JournalEntryTag";
import { JournalEntryTagLink } from "../../../../journals/JournalEntryTagLink";

export interface IEntryTagsRepository {
  getTagsAsync(): Promise<JournalEntryTag[]>;
  /** Returns the id of the new tag, or throws `TagNameTakenError`. */
  addTagAsync(name: string, color: string | null): Promise<number>;
  /** Throws `TagNameTakenError` when renaming to a name in use. */
  updateTagAsync(tag: JournalEntryTag): Promise<void>;
  deleteTagAsync(id: number): Promise<void>;
  getLookupsAsync(): Promise<JournalEntryTagLink[]>;
  addLookupAsync(journalEntryId: number, tagId: number): Promise<number>;
  deleteLookupAsync(journalEntryId: number, tagId: number): Promise<void>;
}
