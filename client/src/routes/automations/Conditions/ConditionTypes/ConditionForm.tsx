import { Button, Paper, Stack, Text } from "@mantine/core";
import type { ConditionGroupType } from "@sproot/common/automation/ConditionTypes";
import type { UseMutationResult } from "@tanstack/react-query";
import type { ReactNode, SubmitEvent } from "react";
import RequestErrorAlert from "../../../../components/RequestErrorAlert";

/** The props every condition form takes. */
export interface ConditionFormProps {
  toggleAddNewCondition: () => void;
  automationId: number;
  groupType: ConditionGroupType;
}

interface ConditionFormLayoutProps {
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  mutation: Pick<UseMutationResult<void, Error, never>, "error" | "isPending">;
  description: string;
  saveDisabled?: boolean;
  /** Shown above the fields. */
  header?: ReactNode;
  /** Shown between the fields and the save button. */
  footer?: ReactNode;
  children: ReactNode;
}

/** Lays out a condition form around its fields, with its save button and the reason the last save failed. */
export default function ConditionForm({
  onSubmit,
  mutation,
  description,
  saveDisabled = false,
  header,
  footer,
  children,
}: ConditionFormLayoutProps) {
  return (
    <form onSubmit={onSubmit}>
      <Stack gap="md">
        <RequestErrorAlert
          title="Unable to save condition"
          error={mutation.error}
        />
        {header}
        <Paper withBorder radius="md" p="md">
          <Stack gap="md">
            <Text size="sm" c="dimmed">
              {description}
            </Text>
            {children}
          </Stack>
        </Paper>
        {footer}
        <Button
          type="submit"
          fullWidth
          disabled={saveDisabled}
          loading={mutation.isPending}
        >
          Save Condition
        </Button>
      </Stack>
    </form>
  );
}
