import type { JournalWithTags } from "@sproot/common/api/v2/Schemas";
import {
  ActionIcon,
  ColorInput,
  Group,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { DefaultColors } from "@sproot/common/utility/Constants";
import { IconArchive, IconInbox } from "@tabler/icons-react";
import { useState } from "react";
import { deleteJournalAsync, saveJournalAsync } from "../../requests/journals";
import { randomDefaultColor } from "../../utils/randomDefaultColor";
import FormActions from "./FormActions";
import FormIntro from "./FormIntro";
import FormSection from "./FormSection";
import TagsSection from "./TagsSection";
import { useSaveWithTags } from "./useSaveWithTags";
import IconSelect from "./utils/IconListImpl";

interface JournalFormProps {
  /** The journal to edit. Without one, the form creates a journal. */
  current?: JournalWithTags;
  onSaved: () => void;
  onDeleted?: () => void;
}

export default function JournalForm({
  current,
  onSaved,
  onDeleted = onSaved,
}: JournalFormProps) {
  const journal = current?.journal;
  const tags = current?.tags ?? [];
  const [tagIds, setTagIds] = useState(tags.map(({ id }) => id));
  const save = useSaveWithTags({
    kind: "journals",
    id: journal?.id,
    tags,
    saveAsync: saveJournalAsync,
  });
  const form = useForm({
    initialValues: {
      title: journal?.title ?? "",
      description: journal?.description ?? "",
      icon: journal?.icon ?? "NullIcon",
      color: journal ? (journal.color ?? "") : randomDefaultColor(),
      archived: journal?.archived ?? false,
    },
    validate: {
      title: (title) =>
        title.trim() && title.trim().length <= 64
          ? null
          : "Title is required (1-64 chars)",
      color: (color) => (color.length <= 7 ? null : "Invalid color"),
    },
  });
  const { archived, color } = form.values;
  const isLocked = journal?.archived === true && archived;

  return (
    <form
      onSubmit={form.onSubmit((values) =>
        save.mutate(
          {
            values: {
              ...values,
              title: values.title.trim(),
              description: values.description.trim(),
            },
            tagIds,
          },
          { onSuccess: onSaved },
        ),
      )}
    >
      <Stack gap="sm">
        <FormIntro
          title={journal?.title ?? "New journal"}
          description={
            journal
              ? "Update this journal's content, appearance, tags, and archived state."
              : "Create a new journal with its own icon, color, and optional tags for faster organization."
          }
        />
        <FormSection>
          <TextInput
            required
            label="Title"
            placeholder="My Journal"
            maxLength={64}
            {...form.getInputProps("title")}
            disabled={isLocked}
          />
          <Textarea
            label="Description"
            placeholder="Notes about this journal"
            minRows={6}
            {...form.getInputProps("description")}
            disabled={isLocked}
          />
        </FormSection>
        <FormSection title="Appearance">
          <IconSelect
            required
            allowDeselect={false}
            label="Icon"
            iconColor={color}
            {...form.getInputProps("icon")}
            disabled={isLocked}
          />
          <ColorInput
            required
            label="Color"
            swatches={[...DefaultColors]}
            {...form.getInputProps("color")}
            disabled={isLocked}
          />
        </FormSection>
        <TagsSection
          kind="journals"
          currentTags={tags}
          selectedIds={tagIds}
          onChange={setTagIds}
        />
        {journal ? (
          <FormSection>
            <Group gap="sm" wrap="nowrap">
              <ActionIcon
                variant={archived ? "filled" : "light"}
                {...(archived ? { color: "gray" } : {})}
                radius="xl"
                size="lg"
                onClick={() => form.setFieldValue("archived", !archived)}
                title={archived ? "Unarchive" : "Archive"}
              >
                {archived ? <IconArchive size={16} /> : <IconInbox size={16} />}
              </ActionIcon>
              <div>
                <Text fw={600}>{archived ? "Archived" : "Active"}</Text>
                <Text size="xs" c="dimmed">
                  {getArchiveNote(journal, archived)}
                </Text>
              </div>
            </Group>
          </FormSection>
        ) : null}
        {isLocked ? (
          <Text size="sm" c="red">
            This journal is archived — unarchive it to make changes.
          </Text>
        ) : null}
        <FormActions
          submitLabel={journal ? "Update Journal" : "Add Journal"}
          isSaving={save.isPending}
          saveError={save.error}
          disabled={isLocked}
          onDelete={journal ? () => deleteJournalAsync(journal.id) : undefined}
          onDeleted={onDeleted}
        />
      </Stack>
    </form>
  );
}

function getArchiveNote(
  { archived: wasArchived, archivedAt }: JournalWithTags["journal"],
  archived: boolean,
): string {
  if (archived === wasArchived) {
    return archived && archivedAt
      ? `Archived ${new Date(archivedAt).toLocaleString()}`
      : "Currently active";
  }
  return archived ? "Will be archived on save" : "Will be unarchived on save";
}
