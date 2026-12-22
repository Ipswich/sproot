import { useQuery } from "@tanstack/react-query";
import RequestErrorAlert from "../../components/RequestErrorAlert";
import {
  type JournalTag,
  type TagKind,
  tagsQuery,
} from "../../requests/journals";
import FormSection from "./FormSection";
import TagsPillsCombo from "./utils/tags/TagsPillsCombo";

interface TagsSectionProps {
  kind: TagKind;
  /** The tags it already has, which show while the others load. */
  currentTags: JournalTag[];
  selectedIds: number[];
  onChange: (ids: number[]) => void;
}

/** Selects the tags of a journal or an entry. */
export default function TagsSection({
  kind,
  currentTags,
  selectedIds,
  onChange,
}: TagsSectionProps) {
  const { data, error } = useQuery(tagsQuery(kind));

  return (
    <FormSection title="Tags">
      <RequestErrorAlert title="Could not load the tags" error={error} />
      <TagsPillsCombo
        allTags={data ?? currentTags}
        value={selectedIds}
        onChange={onChange}
        placeholder="Select tags"
      />
    </FormSection>
  );
}
