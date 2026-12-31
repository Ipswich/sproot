import type { JournalEntryWithTags } from "@sproot/common/api/v2/Schemas";
import { Stack, Textarea, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import {
  deleteJournalEntryAsync,
  type EntryValues,
  saveJournalEntryAsync,
} from "../../../requests/journals";
import FormActions from "../FormActions";
import FormIntro from "../FormIntro";
import FormSection from "../FormSection";
import TagsSection from "../TagsSection";
import { useSaveWithTags } from "../useSaveWithTags";

interface JournalEntryFormProps {
  journalId: number;
  /** The entry to edit. Without one, the form adds an entry. */
  current?: JournalEntryWithTags;
  onSaved: () => void;
  onDeleted?: () => void;
}

export default function JournalEntryForm({
  journalId,
  current,
  onSaved,
  onDeleted = onSaved,
}: JournalEntryFormProps) {
  const entry = current?.entry;
  const tags = current?.tags ?? [];
  const [tagIds, setTagIds] = useState(tags.map(({ id }) => id));
  const save = useSaveWithTags({
    kind: "entries",
    id: entry?.id,
    tags,
    saveAsync: (id, values: EntryValues) =>
      saveJournalEntryAsync(journalId, id, values),
  });
  const form = useForm({
    initialValues: {
      title: entry?.title ?? "",
      content: entry?.content ?? "",
    },
    validate: {
      content: (content) => (content.trim() ? null : "Content is required"),
    },
  });

  return (
    <form
      onSubmit={form.onSubmit(({ title, content }) =>
        save.mutate(
          { values: { title: title.trim() || null, content }, tagIds },
          { onSuccess: onSaved },
        ),
      )}
    >
      <Stack gap="sm">
        <FormIntro
          title={entry ? entry.title || "Edit entry" : "New entry"}
          description={
            entry
              ? "Update the entry text and refine its tags without leaving the journal view."
              : "Capture an entry quickly, then attach any tags that should make it easier to find later."
          }
        />
        <FormSection>
          <TextInput
            label="Title"
            placeholder="Title"
            maxLength={64}
            {...form.getInputProps("title")}
          />
          <Textarea
            required
            label="Content"
            placeholder="Write your entry..."
            autosize
            minRows={5}
            {...form.getInputProps("content")}
          />
        </FormSection>
        <TagsSection
          kind="entries"
          currentTags={tags}
          selectedIds={tagIds}
          onChange={setTagIds}
        />
        <FormActions
          submitLabel={entry ? "Update Entry" : "Add Entry"}
          isSaving={save.isPending}
          saveError={save.error}
          onDelete={entry ? () => deleteJournalEntryAsync(entry.id) : undefined}
          onDeleted={onDeleted}
        />
      </Stack>
    </form>
  );
}
