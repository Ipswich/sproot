import type { Output, OutputAction } from "@sproot/common/api/v2/Schemas";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getOutputActionsByAutomationIdAsync,
  deleteOutputActionAsync,
} from "../../../requests/automations";
import { Sparkline } from "@mantine/charts";
import { ActionIcon, Badge, Group, Paper, Stack, Text } from "@mantine/core";
import { IconPencil } from "@tabler/icons-react";
import { useState, type ReactNode } from "react";
import PageLoadingOverlay from "../../../components/PageLoadingOverlay";
import { Fragment } from "react/jsx-runtime";
import Reveal from "../../../components/Reveal";
import useIsPhone from "./useIsPhone";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import PrecedenceConflictAlert from "./PrecedenceConflictAlert";
import ConfirmDeleteButton from "../../../components/ConfirmDeleteButton";
import { useEventTimes } from "../../common/useSolarLunarTimes";
import EditOutputActionForm from "./EditOutputActionForm";
import { describeLevel, previewCurve } from "./outputLevelForm";
import { previewSensorCurve } from "./sensorLevelForm";
import { sensorsQuery } from "../../../requests/sensors";
import { getOutputActionPrecedenceColor } from "./precedenceColor";

function ActionLabel({
  output,
  outputAction,
  isActive,
}: {
  output: Output;
  outputAction: OutputAction;
  isActive: boolean;
}) {
  const eventTimes = useEventTimes();
  const { curve, range, variation } = outputAction;
  const { data: sensors } = useQuery({
    ...sensorsQuery,
    enabled: curve?.input === "sensor",
  });
  const sensorName =
    curve?.input === "sensor" && sensors
      ? (sensors.find(({ id }) => Number(id) === curve.sensorId)?.name ??
        "a deleted sensor")
      : undefined;
  const shape =
    curve?.input === "sensor"
      ? previewSensorCurve(curve, { isPwm: output.isPwm, range })
      : curve
        ? previewCurve(curve, {
            isPwm: output.isPwm,
            range,
            variation,
            eventTimes,
          })
        : null;
  return (
    <Stack gap={4}>
      <Text fw={500} ta="left">
        {output.name}
      </Text>
      <Text ta="left" size="sm">
        {describeLevel(outputAction, output.isPwm, sensorName)}
      </Text>
      {shape ? (
        <Sparkline
          aria-hidden
          w={150}
          h={32}
          data={shape.map(({ output }) => output)}
          curveType="linear"
          color="teal.6"
        />
      ) : null}
      <Group gap={4}>
        <Badge
          variant="light"
          color={getOutputActionPrecedenceColor(outputAction.precedence)}
          radius="sm"
        >
          {outputAction.precedence} precedence
        </Badge>
        {isActive ? null : (
          <Badge variant="light" color="gray" radius="sm">
            Inactive
          </Badge>
        )}
      </Group>
      {isActive ? null : (
        <Text ta="left" size="sm" c="dimmed">
          Outputs in a group follow the group&apos;s actions.
        </Text>
      )}
    </Stack>
  );
}

export interface OutputActionsTableProps {
  automationId: number;
  outputs: Output[];
  readOnly?: boolean;
}

const FADE = "220ms ease";

/** An action's box. On phones it opens up while editing, to lines between the form and other actions. */
function ActionPaper({
  isEditing,
  isFirst,
  isLast,
  children,
}: {
  isEditing: boolean;
  isFirst: boolean;
  isLast: boolean;
  children: ReactNode;
}) {
  const isOpen = useIsPhone() && isEditing;
  return (
    <Paper
      withBorder
      radius={isOpen ? 0 : "md"}
      px={isOpen ? 0 : "sm"}
      py="sm"
      mx={isOpen ? -1 : 0}
      style={{
        transition: `padding ${FADE}, margin ${FADE}, border-color ${FADE}`,
        ...(isOpen
          ? {
              borderInlineColor: "transparent",
              ...(isFirst ? { borderTopColor: "transparent" } : {}),
              ...(isLast ? { borderBottomColor: "transparent" } : {}),
            }
          : {}),
      }}
    >
      {children}
    </Paper>
  );
}

export default function OutputActionsTable({
  automationId,
  outputs,
  readOnly = false,
}: OutputActionsTableProps) {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<number | null>(null);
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

  const shownActions = (outputActionsQueryFn.data ?? []).flatMap((action) => {
    const output = outputs.find(({ id }) => id == action.outputId);
    return output
      ? [{ action, output, isActive: output.parentOutputId === null }]
      : [];
  });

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
          {outputActionsQueryFn.isSuccess && shownActions.length === 0 ? (
            <Text c="dimmed">None</Text>
          ) : (
            shownActions.map(({ action, output, isActive }, index) => {
              const isEditing = isActive && editingId === action.id;
              return (
                <ActionPaper
                  key={action.id}
                  isEditing={isEditing}
                  isFirst={index === 0}
                  isLast={index === shownActions.length - 1}
                >
                  <Reveal expanded={isEditing}>
                    <EditOutputActionForm
                      action={action}
                      output={output}
                      onClose={() => setEditingId(null)}
                    />
                  </Reveal>
                  <Reveal expanded={!isEditing}>
                    <Group
                      align="center"
                      justify="space-between"
                      wrap="nowrap"
                      gap="xs"
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <ActionLabel
                          output={output}
                          outputAction={action}
                          isActive={isActive}
                        />
                        {isActive ? (
                          <PrecedenceConflictAlert
                            automationId={automationId}
                            output={output}
                            precedence={action.precedence}
                          />
                        ) : null}
                      </div>
                      {readOnly ? null : (
                        <Group gap={4} wrap="nowrap">
                          {isActive ? (
                            <ActionIcon
                              variant="light"
                              size="lg"
                              radius="xl"
                              aria-label={`Edit ${output.name}`}
                              onClick={() => setEditingId(action.id)}
                            >
                              <IconPencil size={16} />
                            </ActionIcon>
                          ) : null}
                          <ConfirmDeleteButton
                            kind="icon"
                            actionIconProps={{
                              variant: "light",
                              size: "lg",
                              radius: "xl",
                            }}
                            onConfirm={() =>
                              deleteOutputActionMutation.mutate(action.id)
                            }
                          />
                        </Group>
                      )}
                    </Group>
                  </Reveal>
                </ActionPaper>
              );
            })
          )}
        </Stack>
      )}
    </Fragment>
  );
}
