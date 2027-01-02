import { JournalTag } from "../../../../journals/JournalTag";
import { JournalTagLink } from "../../../../journals/JournalTagLink";

export interface IJournalTagsRepository {
  getTagsAsync(): Promise<JournalTag[]>;
  /** Returns the id of the new tag, or throws `TagNameTakenError`. */
  addTagAsync(name: string, color: string | null): Promise<number>;
  /** Throws `TagNameTakenError` when renaming to a name in use. */
  updateTagAsync(tag: JournalTag): Promise<void>;
  deleteTagAsync(id: number): Promise<void>;
  getLookupsAsync(): Promise<JournalTagLink[]>;
  addLookupAsync(journalId: number, tagId: number): Promise<number>;
  deleteLookupAsync(journalId: number, tagId: number): Promise<void>;
}
