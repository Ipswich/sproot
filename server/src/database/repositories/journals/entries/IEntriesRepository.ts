import { JournalEntry } from "../../../../journals/JournalEntry";
import { IEntryTagsRepository } from "../tags/IEntryTagsRepository";

export interface IEntriesRepository {
  getEntriesAsync(journalId: number, withContent?: boolean): Promise<JournalEntry[]>;
  getEntryAsync(entryId: number, withContent?: boolean): Promise<JournalEntry[]>;
  addEntryAsync(
    journalId: number,
    name: string | null,
    text: string,
    createdAt?: Date,
  ): Promise<number>;
  updateEntryAsync(entry: JournalEntry): Promise<void>;
  deleteEntryAsync(id: number): Promise<void>;

  tags: IEntryTagsRepository;
}
