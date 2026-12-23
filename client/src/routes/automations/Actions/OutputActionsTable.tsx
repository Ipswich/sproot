import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { SDBOutputAction } from "@sproot/database/SDBOutputAction";
import {
  getOutputActionsByAutomationIdAsync,
  deleteOutputActionAsync,
} from "../../../requests/automations";
import { Badge, Stack, Text } from "@mantine/core";
import PageLoadingOverlay from "../../../components/PageLoadingOverlay";
import { IOutputBase } from "@sproot/outputs/IOutputBase";
import { Fragment } from "react/jsx-runtime";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import PrecedenceConflictAlert from "./PrecedenceConflictAlert";
import DeletablesTable from "../../common/DeletablesTable";
import { getOutputActionPrecedenceColor } from "@sproot/common/automation/OutputActionPrecedence";

function ActionLabel({
  output,
  outputAction,
}: {
  output: IOutputBase;
  outputAction: SDBOutputAction;
}) {
  return (
    <Stack gap={4}>
      <Text fw={500} ta="left">
        {output.name ?? `Output Id: ${output.id}`}
      </Text>
      <Text ta="left" size="sm">
        {describeLevel(outputAction, output.isPwm)}
      </Text>
      <Badge
        variant="light"
        color={getOutputActionPrecedenceColor(outputAction.precedence)}
        radius="sm"
        w="fit-content"
      >
        {outputAction.precedence} precedence
      </Badge>
    </Stack>
  );
}

function describeLevel({ value, curve }: SDBOutputAction, isPwm: boolean) {
  if (curve) {
    const levels = curve.points.map(({ level }) => level);
    return `Follow a daily curve from ${Math.min(...levels)}% to ${Math.max(...levels)}%`;
  }
  return isPwm
    ? `Set level to ${value}%`
    : `Turn ${value == 100 ? "On" : "Off"}`;
}

export interface OutputActionsTableProps {
  automationId: number;
  outputs: IOutputBase[];
  readOnly?: boolean;
}

export default function OutputActionsTable({
  automationId,
  outputs,
  readOnly = false,
}: OutputActionsTableProps) {
  const queryClient = useQueryClient();
  const outputActionsQueryFn = useQuery({
    queryKey: ["outputActions", automationId],
    queryFn: () => getOutputActionsByAutomationIdAsync(automationId),
  });

  const deleteOutputActionMutation = useMutation({
    mutationFn: async (outputActionId: number) => {
      await deleteOutputActionAsync(outputActionId);
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["outputActions", automationId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["outputs"],
      });
    },
  });

  const outputActionRows = (outputActionsQueryFn.data ?? []).flatMap(
    (outputAction) => {
      const output = outputs.find(({ id }) => id == outputAction.outputId);
      if (output?.parentOutputId !== null) {
        return [];
      }
      return {
        id: outputAction.id,
        displayLabel: (
          <>
            <ActionLabel output={output} outputAction={outputAction} />
            <PrecedenceConflictAlert
              automationId={automationId}
              output={output}
              precedence={outputAction.precedence}
            />
          </>
        ),
        deleteFn: (id: number) => deleteOutputActionMutation.mutate(id),
      };
    },
  );

  return (
    <Fragment>
      {outputActionsQueryFn.isLoading ? (
        <PageLoadingOverlay />
      ) : (
        <Stack gap="sm">
          <RequestErrorAlert
            title="Unable to delete action"
            error={deleteOutputActionMutation.error}
          />
          <RequestErrorAlert
            title="Could not load the actions"
            error={outputActionsQueryFn.error}
          />
          {outputActionsQueryFn.isSuccess && outputActionRows.length === 0 ? (
            <Text c="dimmed">None</Text>
          ) : (
            <DeletablesTable
              deletables={outputActionRows}
              readOnly={readOnly}
            />
          )}
        </Stack>
      )}
    </Fragment>
  );
}
