import {
  ActionIcon,
  Anchor,
  Box,
  Breadcrumbs,
  Card,
  Stack,
  Text,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconEdit } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import FormModal from "../../../components/FormModal";
import PageLoadingOverlay from "../../../components/PageLoadingOverlay";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import { journalEntryQuery, journalsQuery } from "../../../requests/journals";
import PageHeader from "../PageHeader";
import TagList from "../utils/tags/TagList";
import JournalEntryForm from "./JournalEntryForm";
import { useHasRole } from "../../../session/useSession";

export default function JournalEntryView() {
  const canEdit = useHasRole("operator");
  const params = useParams();
  const journalId = Number(params["journalId"]);
  const navigate = useNavigate();
  const [editOpened, editModal] = useDisclosure(false);
  const journals = useQuery(journalsQuery);
  const {
    data: current,
    isLoading,
    error,
  } = useQuery(journalEntryQuery(Number(params["entryId"])));

  const journalAddress = `/journals/${journalId}`;
  const journalTitle = journals.data?.find(
    ({ journal }) => journal.id === journalId,
  )?.journal.title;

  if (!current) {
    return (
      <Box p={20} pos="relative" mih={180}>
        {isLoading ? <PageLoadingOverlay /> : null}
        <RequestErrorAlert title="Could not load the entry" error={error} />
        {isLoading || error ? null : "Entry not found"}
      </Box>
    );
  }
  const { entry, tags } = current;

  return (
    <>
      <Box pt={20} px={20}>
        <PageHeader
          backTo={journalAddress}
          action={
            canEdit ? (
              <ActionIcon variant="light" onClick={editModal.open} title="Edit">
                <IconEdit />
              </ActionIcon>
            ) : null
          }
        >
          <Breadcrumbs>
            {journalTitle ? (
              <Anchor
                component="button"
                underline="never"
                truncate
                onClick={() => navigate(journalAddress)}
              >
                {journalTitle}
              </Anchor>
            ) : (
              <Text truncate>Journals</Text>
            )}
            <Text fw={700} truncate>
              {entry.title || "Untitled"}
            </Text>
          </Breadcrumbs>
        </PageHeader>
      </Box>

      <Card shadow="sm" px="md" py="md" radius="md" withBorder>
        <Stack gap={12}>
          <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
            {entry.content}
          </Text>
          <TagList tags={tags} />
          <Text size="xs" c="dimmed">
            Created {new Date(entry.createdAt).toLocaleString()}
          </Text>
        </Stack>
      </Card>
      <FormModal
        opened={editOpened}
        onClose={editModal.close}
        title="Edit Entry"
        size="sm"
      >
        <JournalEntryForm
          journalId={journalId}
          current={current}
          onSaved={editModal.close}
          onDeleted={() => navigate(journalAddress)}
        />
      </FormModal>
    </>
  );
}
