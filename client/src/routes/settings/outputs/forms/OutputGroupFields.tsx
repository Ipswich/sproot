import { Checkbox, Paper, ScrollArea, Stack } from "@mantine/core";
import type { Output } from "@sproot/common/api/v2/Schemas";
import { Models } from "@sproot/common/outputs/Models";
import type { OutputFormState } from "../outputFormValues";

interface OutputGroupFieldsProps {
  /** The group being edited, or undefined for a new one. */
  groupId: number | undefined;
  outputs: Output[];
  form: OutputFormState;
}

/** Picks the outputs of a group. An output that is in another group cannot be picked. */
export default function OutputGroupFields({
  groupId,
  outputs,
  form,
}: OutputGroupFieldsProps) {
  const { groupedOutputIds } = form.values;

  return (
    <Paper withBorder radius="sm" p="sm" mt="xs">
      <ScrollArea.Autosize mah={260} scrollbarSize={8} type="always">
        <Stack gap="sm">
          {outputs
            .filter(({ model }) => model !== Models.OUTPUT_GROUP)
            .map(({ id, name, parentOutputId }) => (
              <Checkbox
                key={id}
                label={name ?? String(id)}
                checked={groupedOutputIds.includes(id)}
                disabled={parentOutputId !== null && parentOutputId !== groupId}
                onChange={(event) =>
                  form.setFieldValue(
                    "groupedOutputIds",
                    event.currentTarget.checked
                      ? [...groupedOutputIds, id]
                      : groupedOutputIds.filter((member) => member !== id),
                  )
                }
              />
            ))}
        </Stack>
      </ScrollArea.Autosize>
    </Paper>
  );
}
