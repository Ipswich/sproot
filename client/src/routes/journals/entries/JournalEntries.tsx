import {
  ActionIcon,
  Box,
  Center,
  Group,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconEdit } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { DateRange } from "../../../components/dateRange";
import DateRangePicker from "../../../components/DateRangePicker";
import FormModal from "../../../components/FormModal";
import PageLoadingOverlay from "../../../components/PageLoadingOverlay";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import SortMenu from "../../../components/SortMenu";
import { journalEntriesQuery, journalsQuery } from "../../../requests/journals";
import {
  journalEntriesFiltersKey,
  journalEntriesSortKey,
} from "../../utility/LocalStorageKeys";
import AnimatedList from "../AnimatedList";
import JournalForm from "../JournalForm";
import JournalIcon from "../JournalIcon";
import {
  ENTRY_SORTS,
  type EntrySort,
  filterEntries,
  sortEntries,
} from "../journalList";
import ListToolbar from "../ListToolbar";
import ManageTagsModal from "../ManageTagsModal";
import PageHeader from "../PageHeader";
import { useStoredSort, useStoredTagFilter } from "../useStoredListSettings";
import TagList from "../utils/tags/TagList";
import TagsPillsCombo from "../utils/tags/TagsPillsCombo";
import JournalEntryCard from "./JournalEntryCard";
import JournalEntryForm from "./JournalEntryForm";
import { useHasRole } from "../../../session/useSession";

const DEFAULT_SORT: EntrySort = { by: "createdAt", direction: "desc" };

export default function JournalEntries() {
  const canEdit = useHasRole("operator");
  const journalId = Number(useParams()["journalId"]);
  const navigate = useNavigate();
  const [editOpened, editModal] = useDisclosure(false);
  const journals = useQuery(journalsQuery);
  const current = journals.data?.find(
    ({ journal }) => journal.id === journalId,
  );

  return (
    <Box p={20} pos="relative" mih={260}>
      {journals.isLoading ? <PageLoadingOverlay /> : null}
      <PageHeader
        backTo="/journals"
        action={
          current && canEdit ? (
            <ActionIcon
              variant="light"
              onClick={editModal.open}
              title="Edit journal"
            >
              <IconEdit />
            </ActionIcon>
          ) : null
        }
      >
        <Text fw={700} truncate>
          {current?.journal.title ?? "Journals"}
        </Text>
      </PageHeader>
      <RequestErrorAlert
        title="Could not load the journal"
        error={journals.error}
      />
      {current ? (
        <Stack>
          <Group wrap="nowrap" align="flex-start" gap={12}>
            <JournalIcon journal={current.journal} size={44} />
            <Stack gap={12}>
              {current.journal.description?.trim() ? (
                <Text size="sm">{current.journal.description}</Text>
              ) : null}
              <TagList tags={current.tags} />
            </Stack>
          </Group>
          <EntriesList journalId={journalId} />
          <FormModal
            opened={editOpened}
            onClose={editModal.close}
            title="Edit Journal"
          >
            <JournalForm
              current={current}
              onSaved={editModal.close}
              onDeleted={() => navigate("/journals")}
            />
          </FormModal>
        </Stack>
      ) : journals.isSuccess ? (
        <Text size="sm" c="dimmed">
          Journal not found
        </Text>
      ) : null}
    </Box>
  );
}

function EntriesList({ journalId }: { journalId: number }) {
  const {
    data: entries = [],
    isLoading,
    error,
  } = useQuery(journalEntriesQuery(journalId));
  const [tagsOpened, tagsModal] = useDisclosure(false);
  const [addOpened, addModal] = useDisclosure(false);
  const [dateRange, setDateRange] = useState<DateRange>([null, null]);
  const [ignoreYear, setIgnoreYear] = useState(false);
  const [sort, setSort] = useStoredSort(
    journalEntriesSortKey(),
    ENTRY_SORTS,
    DEFAULT_SORT,
  );
  const { tags, selectedIds, setSelectedIds } = useStoredTagFilter(
    journalEntriesFiltersKey(),
    entries,
  );

  return (
    <>
      <ListToolbar
        title="Entries"
        description="Add new entries to this journal and manage entry tags."
        createLabel="Add"
        onCreate={addModal.open}
        onManageTags={tagsModal.open}
        sortMenu={
          <SortMenu options={[...ENTRY_SORTS]} sort={sort} onChange={setSort} />
        }
      >
        <TagsPillsCombo
          allTags={tags}
          value={selectedIds}
          onChange={setSelectedIds}
          placeholder="Filter by tags"
        />
        <DateRangePicker
          value={dateRange}
          ignoreYear={ignoreYear}
          onChange={setDateRange}
          placeholder="Filter by date range"
        >
          <Center>
            <Switch
              label="Ignore Year"
              checked={ignoreYear}
              withThumbIndicator={false}
              onChange={(event) => setIgnoreYear(event.currentTarget.checked)}
              size="sm"
            />
          </Center>
        </DateRangePicker>
      </ListToolbar>
      <RequestErrorAlert title="Could not load the entries" error={error} />
      <Box pos="relative" mih={isLoading ? 220 : 0}>
        {isLoading ? <PageLoadingOverlay /> : null}
        <AnimatedList
          items={sortEntries(
            filterEntries(entries, selectedIds, dateRange, ignoreYear),
            sort,
          )}
          getId={({ entry }) => entry.id}
          order={`${sort.by} ${sort.direction}`}
        >
          {(item) => <JournalEntryCard {...item} />}
        </AnimatedList>
      </Box>
      <ManageTagsModal
        kind="entries"
        title="Manage Entry Tags"
        opened={tagsOpened}
        onClose={tagsModal.close}
      />
      <FormModal
        opened={addOpened}
        onClose={addModal.close}
        title="Add Entry"
        size="sm"
      >
        <JournalEntryForm journalId={journalId} onSaved={addModal.close} />
      </FormModal>
    </>
  );
}
