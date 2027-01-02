import { Journal as JournalResponse, JournalWithTags } from "@sproot/common/api/v2/Schemas";
import { Journal } from "../../../journals/Journal";
import { JournalTag } from "../../../journals/JournalTag";
import { toJournalTagResponse } from "../tags/toJournalTagResponse";

export function toJournalResponse(journal: Journal): JournalResponse {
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
  journal: Journal;
  tags: JournalTag[];
}): JournalWithTags {
  return { journal: toJournalResponse(journal), tags: tags.map(toJournalTagResponse) };
}
