import {
  Button,
  Group,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
} from "@mantine/core";
import {
  OUTPUT_ACTION_PRECEDENCE_VALUES,
  OutputActionPrecedence,
} from "@sproot/common/automation/OutputActionPrecedence";
import { IOutputBase } from "@sproot/outputs/IOutputBase";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  addOutputActionAsync,
  type OutputLevel,
} from "../../../requests/automations";
import { useState } from "react";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import NotificationActionForm from "./NotificationActionForm";
import OutputLevelField from "./OutputLevelField";
import {
  defaultLevel,
  toOutputLevel,
  type OutputLevelValues,
} from "./outputLevelForm";
import PrecedenceConflictAlert from "./PrecedenceConflictAlert";

type ActionType = "output" | "notification";

type AddActionOutputOption = Pick<
  IOutputBase,
  | "id"
  | "parentOutputId"
  | "name"
  | "isPwm"
  | "automationTimeout"
  | "actionWarnings"
>;

export interface AddActionWidgetProps {
  automationId: number;
  outputs: AddActionOutputOption[];
  onSaved: () => void;
}

export default function AddActionWidget({
  automationId,
  outputs,
  onSaved,
}: AddActionWidgetProps) {
  const queryClient = useQueryClient();
  const rootOutputs = outputs.filter(
    (output) => output.parentOutputId === null,
  );
  const [actionType, setActionType] = useState<ActionType>("output");
  const [target, setTarget] = useState<{
    outputId: number;
    level: OutputLevelValues;
  }>();
  const [precedence, setPrecedence] =
    useState<OutputActionPrecedence>("Normal");

  const targetOutput = rootOutputs.find(({ id }) => id === target?.outputId);
  const output = targetOutput ?? rootOutputs[0];
  const level =
    target && targetOutput ? target.level : defaultLevel(output?.isPwm);

  const addActionMutation = useMutation({
    mutationFn: ({
      outputId,
      outputLevel,
    }: {
      outputId: number;
      outputLevel: OutputLevel;
    }) => addOutputActionAsync(automationId, outputId, outputLevel, precedence),
    onSuccess: () => {
      setTarget(undefined);
      setPrecedence("Normal");
      onSaved();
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

  if (actionType === "notification") {
    return (
      <Stack gap="md">
        <ActionTypePicker value={actionType} onChange={setActionType} />
        <NotificationActionForm
          automationId={automationId}
          onSaved={() => {
            setActionType("output");
            onSaved();
          }}
        />
      </Stack>
    );
  }

  if (output === undefined) {
    return (
      <Stack gap="md">
        <ActionTypePicker value={actionType} onChange={setActionType} />
        <Text c="dimmed">No outputs are available for output actions.</Text>
      </Stack>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const outputLevel = toOutputLevel(level, output.isPwm);
        if (outputLevel) {
          addActionMutation.mutate({ outputId: output.id, outputLevel });
        }
      }}
    >
      <Stack gap="md">
        <ActionTypePicker value={actionType} onChange={setActionType} />
        <Paper withBorder radius="md" p="md">
          <Stack gap="md">
            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
              <Select
                label="Output"
                allowDeselect={false}
                data={rootOutputs.map((output) => ({
                  value: String(output.id),
                  label: output.name ?? `Output Id: ${output.id}`,
                }))}
                value={String(output.id)}
                onChange={(id) => {
                  const selected = rootOutputs.find(
                    (output) => String(output.id) === id,
                  );
                  if (selected) {
                    setTarget({
                      outputId: selected.id,
                      level: defaultLevel(selected.isPwm),
                    });
                  }
                }}
              />
              <Select
                label="Precedence"
                allowDeselect={false}
                data={[...OUTPUT_ACTION_PRECEDENCE_VALUES]}
                value={precedence}
                onChange={(next) =>
                  setPrecedence((next ?? "Normal") as OutputActionPrecedence)
                }
              />
            </SimpleGrid>
            <PrecedenceConflictAlert
              automationId={automationId}
              output={output}
              precedence={precedence}
            />
            <OutputLevelField
              key={output.id}
              output={output}
              value={level}
              onChange={(level) => setTarget({ outputId: output.id, level })}
            />
          </Stack>
        </Paper>
        <RequestErrorAlert
          title="Unable to save action"
          error={addActionMutation.error}
        />
        <Group justify="center" mt="xs">
          <Button type="submit" fullWidth loading={addActionMutation.isPending}>
            Save Action
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function ActionTypePicker({
  value,
  onChange,
}: {
  value: ActionType;
  onChange: (value: ActionType) => void;
}) {
  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Choose what happens when this automation is triggered.
        </Text>
        <SegmentedControl
          fullWidth
          radius="md"
          data={[
            { value: "output", label: "Output" },
            { value: "notification", label: "Notification" },
          ]}
          value={value}
          onChange={(next) => onChange(next as ActionType)}
        />
      </Stack>
    </Paper>
  );
}
