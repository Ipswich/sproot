import type { IEntriesRepository } from "./IEntriesRepository";
import { JournalEntry } from "../../../../journals/JournalEntry";
import { Knex } from "knex";
import type { JournalEntryRow } from "../../../Rows";
import { BaseKnexRepository, queryTable } from "../../utils/BaseKnexRepository";
import type { IEntryTagsRepository } from "../tags/IEntryTagsRepository";
import { EntryTagsRepository } from "../tags/EntryTagsRepository";

type SelectedEntryRow = Omit<JournalEntryRow, "content"> &
  Partial<Pick<JournalEntryRow, "content">>;

function toJournalEntry(row: SelectedEntryRow): JournalEntry {
  return {
    id: row.id,
    journalId: row.journal_id,
    title: row.title,
    content: row.content,
    createdAt: row.createdAt,
    editedAt: row.editedAt,
  };
}

export class EntriesRepository extends BaseKnexRepository implements IEntriesRepository {
  tags: IEntryTagsRepository;

  constructor(connection: Knex) {
    super(connection);
    this.tags = new EntryTagsRepository(connection);
  }

  async getEntriesAsync(journalId: number, withContent?: boolean): Promise<JournalEntry[]> {
    const rows = await this.#select(withContent)
      .where("journal_id", journalId)
      .orderBy("id", "asc");
    return rows.map(toJournalEntry);
  }

  async getEntryAsync(entryId: number, withContent?: boolean): Promise<JournalEntry[]> {
    const rows = await this.#select(withContent).where("id", entryId);
    return rows.map(toJournalEntry);
  }

  #select(withContent = false) {
    return this.table("journal_entries").select<SelectedEntryRow[]>(
      "id",
      "journal_id",
      "title",
      "createdAt",
      "editedAt",
      ...(withContent ? (["content"] as const) : []),
    );
  }

  async addEntryAsync(
    journalId: number,
    name: string | null,
    text: string,
    createdAt: Date = new Date(),
  ): Promise<number> {
    return this.connection.transaction(async (transaction) => {
      const [entry] = await queryTable(transaction, "journal_entries")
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

  async updateEntryAsync(entry: JournalEntry): Promise<void> {
    await this.connection.transaction(async (transaction) => {
      await queryTable(transaction, "journal_entries").where("id", entry.id).update({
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
      const [deleted] = await queryTable(transaction, "journal_entries")
        .where("id", id)
        .delete()
        .returning<{ journal_id: number }[]>("journal_id");
      if (deleted) {
        await this.#markJournalEditedAsync(transaction, deleted.journal_id);
      }
    });
  }

  async #markJournalEditedAsync(transaction: Knex.Transaction, journalId: number): Promise<void> {
    await queryTable(transaction, "journals")
      .where("id", journalId)
      .update({ editedAt: new Date() });
  }
}
