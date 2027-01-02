import type { IEntryTagsRepository } from "./IEntryTagsRepository";
import { JournalEntryTag } from "../../../../journals/JournalEntryTag";
import { JournalEntryTagLink } from "../../../../journals/JournalEntryTagLink";
import { BaseKnexRepository } from "../../utils/BaseKnexRepository";
import { toTagNameTakenError } from "./TagNameTakenError";

export class EntryTagsRepository extends BaseKnexRepository implements IEntryTagsRepository {
  async getTagsAsync(): Promise<JournalEntryTag[]> {
    return this.table("journal_entry_tags").select("*");
  }

  async addTagAsync(name: string, color: string | null): Promise<number> {
    try {
      return await this.insertAndGetIdAsync("journal_entry_tags", { name, color });
    } catch (error) {
      throw toTagNameTakenError(error, name);
    }
  }

  async updateTagAsync(tag: JournalEntryTag): Promise<void> {
    try {
      await this.table("journal_entry_tags")
        .where("id", tag.id)
        .update({ name: tag.name, color: tag.color });
    } catch (error) {
      throw toTagNameTakenError(error, tag.name);
    }
  }

  async deleteTagAsync(id: number): Promise<void> {
    return this.table("journal_entry_tags").where("id", id).delete();
  }

  async getLookupsAsync(): Promise<JournalEntryTagLink[]> {
    const rows = await this.table("journal_entry_tag_lookup").select("*");
    return rows.map((row) => ({
      id: row.id,
      journalEntryId: row.journal_entry_id,
      tagId: row.tag_id,
    }));
  }

  async addLookupAsync(journalEntryId: number, tagId: number): Promise<number> {
    return this.insertAndGetIdAsync("journal_entry_tag_lookup", {
      journal_entry_id: journalEntryId,
      tag_id: tagId,
    });
  }

  async deleteLookupAsync(journalEntryId: number, tagId: number): Promise<void> {
    return this.table("journal_entry_tag_lookup")
      .where({ journal_entry_id: journalEntryId, tag_id: tagId })
      .delete();
  }
}
