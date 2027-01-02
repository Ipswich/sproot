import { JournalTag as JournalTagResponse } from "@sproot/common/api/v2/Schemas";
import { JournalEntryTag } from "../../../journals/JournalEntryTag";
import { JournalTag } from "../../../journals/JournalTag";

export function toJournalTagResponse(tag: JournalTag | JournalEntryTag): JournalTagResponse {
  return { id: tag.id, name: tag.name, color: tag.color };
}
