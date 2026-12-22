import { Stack } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useQuery } from "@tanstack/react-query";
import FormModal from "../../components/FormModal";
import PageLoadingOverlay from "../../components/PageLoadingOverlay";
import RequestErrorAlert from "../../components/RequestErrorAlert";
import SortMenu from "../../components/SortMenu";
import { journalsQuery } from "../../requests/journals";
import {
  journalsFiltersKey,
  journalsSortKey,
} from "../utility/LocalStorageKeys";
import AnimatedList from "./AnimatedList";
import JournalCard from "./JournalCard";
import JournalForm from "./JournalForm";
import {
  ARCHIVED_TAG,
  filterJournals,
  JOURNAL_SORTS,
  type JournalSort,
  sortJournals,
} from "./journalList";
import ListToolbar from "./ListToolbar";
import ManageTagsModal from "./ManageTagsModal";
import { useStoredSort, useStoredTagFilter } from "./useStoredListSettings";
import TagsPillsCombo from "./utils/tags/TagsPillsCombo";

const DEFAULT_SORT: JournalSort = { by: "editedAt", direction: "desc" };
const EXTRA_TAGS = [ARCHIVED_TAG];

export default function Journals() {
  const { data: journals = [], isLoading, error } = useQuery(journalsQuery);
  const [tagsOpened, tagsModal] = useDisclosure(false);
  const [createOpened, createModal] = useDisclosure(false);
  const [sort, setSort] = useStoredSort(
    journalsSortKey(),
    JOURNAL_SORTS,
    DEFAULT_SORT,
  );
  const { tags, selectedIds, setSelectedIds } = useStoredTagFilter(
    journalsFiltersKey(),
    journals,
    EXTRA_TAGS,
  );

  return (
    <Stack pos="relative" mih={260}>
      {isLoading ? <PageLoadingOverlay /> : null}
      <ListToolbar
        title="Journal Workspace"
        description="Create journals, manage tags, and organize your workspace."
        createLabel="Create"
        onCreate={createModal.open}
        onManageTags={tagsModal.open}
        sortMenu={
          <SortMenu
            options={[...JOURNAL_SORTS]}
            sort={sort}
            onChange={setSort}
          />
        }
      >
        <TagsPillsCombo
          allTags={tags}
          value={selectedIds}
          onChange={setSelectedIds}
          placeholder="Filter by tags"
        />
      </ListToolbar>
      <RequestErrorAlert title="Could not load the journals" error={error} />
      <AnimatedList
        items={sortJournals(filterJournals(journals, selectedIds), sort)}
        getId={({ journal }) => journal.id}
        order={`${sort.by} ${sort.direction}`}
      >
        {(item) => <JournalCard {...item} />}
      </AnimatedList>
      <ManageTagsModal
        kind="journals"
        title="Manage Journal Tags"
        opened={tagsOpened}
        onClose={tagsModal.close}
      />
      <FormModal
        opened={createOpened}
        onClose={createModal.close}
        title="Add Journal"
      >
        <JournalForm onSaved={createModal.close} />
      </FormModal>
    </Stack>
  );
}
