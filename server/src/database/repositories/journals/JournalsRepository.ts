import type { IJournalRepository } from "./IJournalRepository";
import { SDBJournal } from "@sproot/common/database/SDBJournal";
import { Knex } from "knex";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import type { IEntriesRepository } from "./entries/IEntriesRepository";
import type { IJournalTagsRepository } from "./tags/IJournalTagsRepository";
import { EntriesRepository } from "./entries/EntriesRepository";
import { JournalTagsRepository } from "./tags/JournalTagsRepository";

export class JournalsRepository extends BaseKnexRepository implements IJournalRepository {
  entries: IEntriesRepository;
  tags: IJournalTagsRepository;

  constructor(connection: Knex) {
    super(connection);
    this.entries = new EntriesRepository(connection);
    this.tags = new JournalTagsRepository(connection);
  }

  async getAllAsync(): Promise<SDBJournal[]> {
    return this.connection("journals").select("*");
  }

  async getByIdAsync(id: number): Promise<SDBJournal[]> {
    return this.connection("journals").where("id", id).select("*");
  }

  async addAsync(
    title: string,
    description: string | null,
    icon: string | null,
    color: string | null,
    startDate?: Date | null,
  ): Promise<number> {
    const createdAt = startDate ?? new Date();
    return this.insertAndGetIdAsync("journals", {
      title,
      description,
      archived: false,
      icon,
      color,
      createdAt,
      editedAt: createdAt,
      archivedAt: null,
    });
  }

  async updateAsync(journal: SDBJournal): Promise<void> {
    const archivedAt = journal.archived ? (journal.archivedAt ?? new Date()) : null;
    return this.connection("journals").where("id", journal.id).update({
      title: journal.title,
      description: journal.description,
      archived: journal.archived,
      icon: journal.icon,
      color: journal.color,
      editedAt: journal.editedAt,
      archivedAt,
    });
  }

  async deleteAsync(id: number): Promise<void> {
    return this.connection("journals").where("id", id).delete();
  }
}
