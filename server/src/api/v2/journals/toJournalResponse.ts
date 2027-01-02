import { Journal, JournalWithTags } from "@sproot/common/api/v2/Schemas";
import { SDBJournal } from "@sproot/common/database/SDBJournal";
import { SDBJournalTag } from "@sproot/common/database/SDBJournalTag";
import { toJournalTagResponse } from "../tags/toJournalTagResponse";

export function toJournalResponse(journal: SDBJournal): Journal {
  return {
    id: journal.id,
    title: journal.title,
    description: journal.description,
    icon: journal.icon,
    color: journal.color,
    archived: journal.archived,
    createdAt: journal.createdAt.toISOString(),
    editedAt: journal.editedAt.toISOString(),
    archivedAt: journal.archivedAt?.toISOString() ?? null,
  };
}

export function toJournalWithTagsResponse({
  journal,
  tags,
}: {
  journal: SDBJournal;
  tags: SDBJournalTag[];
}): JournalWithTags {
  return { journal: toJournalResponse(journal), tags: tags.map(toJournalTagResponse) };
}
