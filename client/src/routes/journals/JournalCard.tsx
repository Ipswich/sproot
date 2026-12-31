import type { JournalWithTags } from "@sproot/common/api/v2/Schemas";
import { Badge, Box, Group, Stack, Text } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import JournalIcon from "./JournalIcon";
import CardWrapper from "./utils/cards/CardWrapper";
import TagList from "./utils/tags/TagList";

export default function JournalCard({ journal, tags }: JournalWithTags) {
  const navigate = useNavigate();

  return (
    <CardWrapper onClick={() => navigate(`/journals/${journal.id}`)}>
      <Stack gap={6}>
        <Group wrap="nowrap" gap={10}>
          <JournalIcon journal={journal} size={40} />
          <Box flex={1} miw={0}>
            <Text fw={700} truncate>
              {journal.title}
            </Text>
            <Text fz="sm" c="dimmed" truncate>
              {journal.description}
            </Text>
          </Box>
          {journal.archived ? (
            <Badge
              variant="dot"
              color="lightgray"
              radius="sm"
              style={{ flexShrink: 0 }}
              title={
                journal.archivedAt
                  ? `Archived ${new Date(journal.archivedAt).toLocaleString()}`
                  : "Archived"
              }
            >
              Archived
            </Badge>
          ) : null}
        </Group>
        <TagList tags={tags} />
        {journal.editedAt ? (
          <Text fz="xs" c="dimmed">
            Edited {new Date(journal.editedAt).toLocaleString()}
          </Text>
        ) : null}
      </Stack>
    </CardWrapper>
  );
}
