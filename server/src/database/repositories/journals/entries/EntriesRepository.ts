import type { IEntriesRepository } from "./IEntriesRepository";
import { SDBJournalEntry } from "@sproot/common/database/SDBJournalEntry";
import { Knex } from "knex";
import { BaseKnexRepository } from "../../utils/BaseKnexRepository";
import type { IEntryTagsRepository } from "../tags/IEntryTagsRepository";
import { EntryTagsRepository } from "../tags/EntryTagsRepository";

export class EntriesRepository extends BaseKnexRepository implements IEntriesRepository {
  tags: IEntryTagsRepository;

  constructor(connection: Knex) {
    super(connection);
    this.tags = new EntryTagsRepository(connection);
  }

  async getEntriesAsync(journalId: number, withContent?: boolean): Promise<SDBJournalEntry[]> {
    if (!withContent) {
      return this.connection("journal_entries")
        .where("journal_id", journalId)
        .select("id", "journal_id as journalId", "title", "createdAt", "editedAt");
    }
    return this.connection("journal_entries")
      .where("journal_id", journalId)
      .select("id", "journal_id as journalId", "title", "content", "createdAt", "editedAt");
  }

  async getEntryAsync(entryId: number, withContent?: boolean): Promise<SDBJournalEntry[]> {
    if (!withContent) {
      return this.connection("journal_entries")
        .where("id", entryId)
        .select("id", "journal_id as journalId", "title", "createdAt", "editedAt");
    }
    return this.connection("journal_entries")
      .where("id", entryId)
      .select("id", "journal_id as journalId", "title", "content", "createdAt", "editedAt");
  }

  async addEntryAsync(
    journalId: number,
    name: string | null,
    text: string,
    createdAt: Date = new Date(),
  ): Promise<number> {
    return this.connection.transaction(async (transaction) => {
      const [entry] = await transaction("journal_entries")
        .insert({
          journal_id: journalId,
          title: name,
          content: text,
          createdAt,
          editedAt: createdAt,
        })
        .returning<{ id: number }[]>("id");
      await this.#markJournalEditedAsync(transaction, journalId);
      return entry!.id;
    });
  }

  async updateEntryAsync(entry: SDBJournalEntry): Promise<void> {
    await this.connection.transaction(async (transaction) => {
      await transaction("journal_entries").where("id", entry.id).update({
        journal_id: entry.journalId,
        title: entry.title,
        content: entry.content,
        editedAt: entry.editedAt,
      });
      await this.#markJournalEditedAsync(transaction, entry.journalId);
    });
  }

  async deleteEntryAsync(id: number): Promise<void> {
    await this.connection.transaction(async (transaction) => {
      const [deleted] = await transaction("journal_entries")
        .where("id", id)
        .delete()
        .returning<{ journal_id: number }[]>("journal_id");
      if (deleted) {
        await this.#markJournalEditedAsync(transaction, deleted.journal_id);
      }
    });
  }

  async #markJournalEditedAsync(transaction: Knex.Transaction, journalId: number): Promise<void> {
    await transaction("journals").where("id", journalId).update({ editedAt: new Date() });
  }
}
