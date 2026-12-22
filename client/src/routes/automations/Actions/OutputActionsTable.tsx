import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { SDBOutputAction } from "@sproot/database/SDBOutputAction";
import {
  getOutputActionsByAutomationIdAsync,
  deleteOutputActionAsync,
} from "../../../requests/requests_v2";
import { Badge, Stack, Text, LoadingOverlay } from "@mantine/core";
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
        {output.isPwm
          ? `Set level to ${outputAction.value}%`
          : `Turn ${outputAction.value == 100 ? "On" : "Off"}`}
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
        <LoadingOverlay
          style={{ height: "100%", pointerEvents: "none" }}
          visible={outputActionsQueryFn.isLoading}
          zIndex={90}
          overlayProps={{
            backgroundOpacity: 0.92,
            color: "var(--mantine-color-body)",
          }}
          loaderProps={{ color: "teal", type: "bars", size: "lg" }}
        />
      ) : (
        <Stack gap="sm">
          <RequestErrorAlert
            title="Unable to delete action"
            error={deleteOutputActionMutation.error}
          />
          {outputActionRows.length === 0 ? (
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
