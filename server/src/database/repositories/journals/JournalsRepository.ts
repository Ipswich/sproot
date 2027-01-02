import type { IJournalRepository } from "./IJournalRepository";
import { Journal } from "../../../journals/Journal";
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

  async getAllAsync(): Promise<Journal[]> {
    return this.table("journals").select("*").orderBy("id", "asc");
  }

  async getByIdAsync(id: number): Promise<Journal[]> {
    return this.table("journals").where("id", id).select("*");
  }

  async addAsync(
    title: string,
    description: string | null,
    icon: string | null,
    color: string | null,
    startDate?: Date | null,
    archived = false,
  ): Promise<number> {
    const createdAt = startDate ?? new Date();
    return this.insertAndGetIdAsync("journals", {
      title,
      description,
      archived,
      icon,
      color,
      createdAt,
      editedAt: createdAt,
      archivedAt: archived ? createdAt : null,
    });
  }

  async updateAsync(journal: Journal): Promise<void> {
    const archivedAt = journal.archived ? (journal.archivedAt ?? new Date()) : null;
    return this.table("journals").where("id", journal.id).update({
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
    return this.table("journals").where("id", id).delete();
  }
}
