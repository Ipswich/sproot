import type { JournalTag } from "@sproot/common/api/v2/Schemas";
import {
  ActionIcon,
  ColorInput,
  type ColorInputProps,
  Group,
  Stack,
  TextInput,
} from "@mantine/core";
import { DefaultColors } from "@sproot/common/utility/Constants";
import { IconDeviceFloppy, IconPlus } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import ConfirmDeleteButton from "../../components/ConfirmDeleteButton";
import FormModal from "../../components/FormModal";
import RequestErrorAlert from "../../components/RequestErrorAlert";
import {
  addTagAsync,
  deleteTagAsync,
  JOURNALS_KEY,
  type TagKind,
  tagsQuery,
  updateTagAsync,
} from "../../requests/journals";
import { randomDefaultColor } from "../../utils/randomDefaultColor";
import FormIntro from "./FormIntro";
import FormSection from "./FormSection";

// iOS zooms in on fields with a smaller font.
const INPUT_STYLES = { input: { fontSize: 16 } };

interface ManageTagsModalProps {
  kind: TagKind;
  title: string;
  opened: boolean;
  onClose: () => void;
}

export default function ManageTagsModal({
  kind,
  title,
  opened,
  onClose,
}: ManageTagsModalProps) {
  return (
    <FormModal opened={opened} onClose={onClose} title={title} size="md">
      <ManageTags kind={kind} title={title} />
    </FormModal>
  );
}

function useTagMutation(mutationFn: () => Promise<void>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => queryClient.invalidateQueries({ queryKey: JOURNALS_KEY }),
  });
}

function ManageTags({ kind, title }: { kind: TagKind; title: string }) {
  const { data: tags = [], error } = useQuery(tagsQuery(kind));

  return (
    <Stack gap="md">
      <FormIntro
        title={title}
        description="Create, rename, recolor, and remove tags without leaving the current workflow."
      />
      <NewTag kind={kind} />
      <RequestErrorAlert title="Could not load the tags" error={error} />
      <Stack gap="sm">
        {[...tags]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((tag) => (
            <EditableTag key={tag.id} kind={kind} tag={tag} />
          ))}
      </Stack>
    </Stack>
  );
}

function TagColorInput(props: ColorInputProps) {
  return (
    <ColorInput
      flex={1}
      aria-label="Tag color"
      placeholder="#RRGGBB"
      swatches={[...DefaultColors]}
      format="hex"
      popoverProps={{ withinPortal: true }}
      styles={INPUT_STYLES}
      {...props}
    />
  );
}

function NewTag({ kind }: { kind: TagKind }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(randomDefaultColor);
  const add = useTagMutation(() =>
    addTagAsync(kind, { name: name.trim(), color }),
  );

  return (
    <FormSection title="Add tag">
      <TextInput
        placeholder="New tag"
        styles={INPUT_STYLES}
        value={name}
        onChange={(event) => setName(event.currentTarget.value)}
      />
      <Group wrap="nowrap">
        <TagColorInput value={color} onChange={setColor} />
        <ActionIcon
          variant="light"
          radius="xl"
          size="lg"
          aria-label="Add tag"
          disabled={!name.trim() || !color}
          loading={add.isPending}
          onClick={() =>
            add.mutate(undefined, {
              onSuccess: () => {
                setName("");
                setColor(randomDefaultColor());
              },
            })
          }
        >
          <IconPlus size={18} />
        </ActionIcon>
      </Group>
      <RequestErrorAlert title="Could not add the tag" error={add.error} />
    </FormSection>
  );
}

function EditableTag({ kind, tag }: { kind: TagKind; tag: JournalTag }) {
  const [edits, setEdits] = useState<{ name?: string; color?: string }>({});
  const { name, color } = { name: tag.name, color: tag.color ?? "", ...edits };
  const update = useTagMutation(() =>
    updateTagAsync(kind, { id: tag.id, name: name.trim(), color }),
  );
  const remove = useTagMutation(() => deleteTagAsync(kind, tag.id));

  return (
    <FormSection>
      <TextInput
        required
        aria-label="Tag name"
        styles={INPUT_STYLES}
        value={name}
        onChange={(event) =>
          setEdits({ ...edits, name: event.currentTarget.value })
        }
      />
      <Group wrap="nowrap">
        <TagColorInput
          value={color}
          onChange={(newColor) => setEdits({ ...edits, color: newColor })}
        />
        <Group gap="xs" wrap="nowrap">
          <ActionIcon
            variant="light"
            radius="xl"
            size="lg"
            aria-label="Save tag"
            disabled={!name.trim() || !color}
            loading={update.isPending}
            onClick={() =>
              update.mutate(undefined, { onSuccess: () => setEdits({}) })
            }
          >
            <IconDeviceFloppy size={18} />
          </ActionIcon>
          <ConfirmDeleteButton
            kind="icon"
            loading={remove.isPending}
            actionIconProps={{ variant: "light", radius: "xl", size: "lg" }}
            onConfirm={() => remove.mutate()}
          />
        </Group>
      </Group>
      <RequestErrorAlert title="Could not save the tag" error={update.error} />
      <RequestErrorAlert
        title="Could not delete the tag"
        error={remove.error}
      />
    </FormSection>
  );
}
