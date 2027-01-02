import type { IJournalTagsRepository } from "./IJournalTagsRepository";
import { JournalTag } from "../../../../journals/JournalTag";
import { JournalTagLink } from "../../../../journals/JournalTagLink";
import { BaseKnexRepository } from "../../utils/BaseKnexRepository";
import { toTagNameTakenError } from "./TagNameTakenError";

export class JournalTagsRepository extends BaseKnexRepository implements IJournalTagsRepository {
  async getTagsAsync(): Promise<JournalTag[]> {
    return this.table("journal_tags").select("*");
  }

  async addTagAsync(name: string, color: string | null): Promise<number> {
    try {
      return await this.insertAndGetIdAsync("journal_tags", { name, color });
    } catch (error) {
      throw toTagNameTakenError(error, name);
    }
  }

  async updateTagAsync(tag: JournalTag): Promise<void> {
    try {
      await this.table("journal_tags")
        .where("id", tag.id)
        .update({ name: tag.name, color: tag.color });
    } catch (error) {
      throw toTagNameTakenError(error, tag.name);
    }
  }

  async deleteTagAsync(id: number): Promise<void> {
    return this.table("journal_tags").where("id", id).delete();
  }

  async getLookupsAsync(): Promise<JournalTagLink[]> {
    const rows = await this.table("journal_tag_lookup").select("*");
    return rows.map((row) => ({ id: row.id, journalId: row.journal_id, tagId: row.tag_id }));
  }

  async addLookupAsync(journalId: number, tagId: number): Promise<number> {
    return this.insertAndGetIdAsync("journal_tag_lookup", { journal_id: journalId, tag_id: tagId });
  }

  async deleteLookupAsync(journalId: number, tagId: number): Promise<void> {
    return this.table("journal_tag_lookup")
      .where({ journal_id: journalId, tag_id: tagId })
      .delete();
  }
}
