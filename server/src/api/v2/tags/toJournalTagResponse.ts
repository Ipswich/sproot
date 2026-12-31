import { JournalTag } from "@sproot/common/api/v2/Schemas";
import { SDBJournalEntryTag } from "@sproot/common/database/SDBJournalEntryTag";
import { SDBJournalTag } from "@sproot/common/database/SDBJournalTag";

export function toJournalTagResponse(tag: SDBJournalTag | SDBJournalEntryTag): JournalTag {
  return { id: tag.id, name: tag.name, color: tag.color };
}
