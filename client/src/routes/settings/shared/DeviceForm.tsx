import {
  Button,
  ColorInput,
  ColorPicker,
  Group,
  Paper,
  Stack,
  Text,
} from "@mantine/core";
import type { GetInputPropsReturnType } from "@mantine/form";
import { DefaultColors } from "@sproot/common/utility/Constants";
import type { UseMutationResult } from "@tanstack/react-query";
import type { FormEventHandler, ReactNode } from "react";
import ConfirmDeleteButton from "../../../components/ConfirmDeleteButton";
import RequestErrorAlert from "../../../components/RequestErrorAlert";

type MutationState = Pick<
  UseMutationResult<unknown, Error, never>,
  "isPending" | "error"
>;

interface DeviceFormProps {
  title: string;
  description: string;
  submitLabel: string;
  colorProps: GetInputPropsReturnType;
  onSubmit: FormEventHandler<HTMLFormElement>;
  save: MutationState;
  remove: MutationState;
  /** Leave this out for a device that does not exist yet. */
  onDelete?: (() => void) | undefined;
  children: ReactNode;
}

/** The frame that the forms for outputs and sensors share, with the device's own fields as `children`. */
export default function DeviceForm({
  title,
  description,
  submitLabel,
  colorProps,
  onSubmit,
  save,
  remove,
  onDelete,
  children,
}: DeviceFormProps) {
  const isBusy = save.isPending || remove.isPending;
  const buttonWidth = { base: "100%", sm: "auto" };

  return (
    <form onSubmit={onSubmit}>
      <Stack gap="sm">
        <Paper withBorder radius="lg" p={{ base: "sm", sm: "md" }}>
          <Stack gap="xs">
            <Text fw={600}>{title}</Text>
            <Text size="sm" c="dimmed">
              {description}
            </Text>
          </Stack>
        </Paper>
        <Paper withBorder radius="md" p="sm">
          <Stack gap="sm">{children}</Stack>
        </Paper>
        <Paper withBorder radius="md" p="sm">
          <Stack gap="sm">
            <Text fw={600} size="sm">
              Appearance
            </Text>
            <ColorInput readOnly label="Color" required {...colorProps} />
            <ColorPicker
              size="xs"
              fullWidth
              swatches={[...DefaultColors]}
              value={colorProps.value}
              onChange={colorProps.onChange}
            />
          </Stack>
        </Paper>
        <RequestErrorAlert title="Could not save" error={save.error} />
        <RequestErrorAlert title="Could not delete" error={remove.error} />
        <Group
          justify={onDelete ? "space-between" : "flex-end"}
          mt="xs"
          wrap="wrap"
        >
          <Button
            variant="light"
            type="submit"
            disabled={isBusy}
            w={buttonWidth}
          >
            {submitLabel}
          </Button>
          {onDelete ? (
            <ConfirmDeleteButton
              disabled={isBusy}
              buttonProps={{ variant: "light", w: buttonWidth }}
              onConfirm={onDelete}
            />
          ) : null}
        </Group>
      </Stack>
    </form>
  );
}
