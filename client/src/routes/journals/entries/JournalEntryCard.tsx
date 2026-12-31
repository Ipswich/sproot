import type { JournalEntryWithTags } from "@sproot/common/api/v2/Schemas";
import { Stack, Text } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import CardWrapper from "../utils/cards/CardWrapper";
import TagList from "../utils/tags/TagList";

export default function JournalEntryCard({
  entry,
  tags,
}: JournalEntryWithTags) {
  const navigate = useNavigate();

  return (
    <CardWrapper
      onClick={() =>
        navigate(`/journals/${entry.journalId}/entries/${entry.id}`)
      }
    >
      <Stack gap={6}>
        <Text fw={700} truncate>
          {entry.title || "Untitled"}
        </Text>
        <TagList tags={tags} />
        <Text fz="xs" c="dimmed">
          Created {new Date(entry.createdAt).toLocaleString()}
        </Text>
      </Stack>
    </CardWrapper>
  );
}
