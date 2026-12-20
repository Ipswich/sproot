import {
  Alert,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Slider,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import {
  OUTPUT_ACTION_PRECEDENCE_VALUES,
  OutputActionPrecedence,
  getOutputActionPrecedenceColor,
} from "@sproot/common/automation/OutputActionPrecedence";
import { IOutputBase } from "@sproot/outputs/IOutputBase";
import { useForm } from "@mantine/form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { addOutputActionAsync } from "../../../requests/requests_v2";
import NotificationActionForm from "./NotificationActionForm";

function PrecedenceText({ precedence }: { precedence: string }) {
  return (
    <Text inherit c={getOutputActionPrecedenceColor(precedence)} span fw={600}>
      {precedence}
    </Text>
  );
}

type ActionType = "output" | "notification";

type AddActionOutputOption = Pick<
  IOutputBase,
  "id" | "parentOutputId" | "name" | "isPwm" | "actionWarnings"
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

  const actionForm = useForm({
    initialValues: {
      actionType: "output" as ActionType,
      outputId: String(rootOutputs[0]?.id ?? ""),
      value: rootOutputs[0]?.isPwm ? 50 : 100,
      precedence: "Normal" as OutputActionPrecedence,
    },
    validate: {
      outputId: (value, values) =>
        values.actionType === "output" && value.trim().length === 0
          ? "Output must be provided"
          : null,
    },
  });

  const addActionMutation = useMutation({
    mutationFn: async (values: typeof actionForm.values) => {
      await addOutputActionAsync(
        automationId,
        parseInt(values.outputId),
        values.value,
        values.precedence,
      );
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

  const selectedOutput = rootOutputs.find(
    (output) => String(output.id) === actionForm.values.outputId,
  );
  const selectedWarning = selectedOutput?.actionWarnings.find(
    (warning) => warning.precedence === actionForm.values.precedence,
  );
  const conflictingAutomations = (selectedWarning?.actions ?? []).filter(
    (action) => action.automationId !== automationId,
  );

  if (actionForm.values.actionType === "notification") {
    return (
      <Stack gap="md">
        <ActionTypePicker
          value={actionForm.values.actionType}
          onChange={(value) => actionForm.setFieldValue("actionType", value)}
        />
        <NotificationActionForm
          automationId={automationId}
          onSaved={() => {
            actionForm.setFieldValue("actionType", "output");
            onSaved();
          }}
        />
      </Stack>
    );
  }

  return (
    <form
      onSubmit={actionForm.onSubmit(async (values) => {
        await addActionMutation.mutateAsync(values);
        actionForm.reset();
        actionForm.setFieldValue("actionType", "output");
        actionForm.setFieldValue("outputId", String(rootOutputs[0]?.id ?? ""));
        actionForm.setFieldValue("value", rootOutputs[0]?.isPwm ? 50 : 100);
        actionForm.setFieldValue("precedence", "Normal");
        onSaved();
      })}
    >
      <Stack gap="md">
        <ActionTypePicker
          value={actionForm.values.actionType}
          onChange={(value) => actionForm.setFieldValue("actionType", value)}
        />
        {actionForm.values.actionType === "output" ? (
          rootOutputs.length === 0 ? (
            <Text c="dimmed">No outputs are available for output actions.</Text>
          ) : (
            <Paper withBorder radius="md" p="md">
              <Stack gap="md">
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                  <Select
                    data={rootOutputs.map((output) => ({
                      value: String(output.id),
                      label: output.name ?? `Output Id: ${output.id}`,
                    }))}
                    label="Output"
                    {...actionForm.getInputProps("outputId")}
                    onChange={(value) => {
                      actionForm.setFieldValue("outputId", value ?? "");
                      const selectedOutput = rootOutputs.find(
                        (output) => String(output.id) === value,
                      );
                      actionForm.setFieldValue(
                        "value",
                        selectedOutput?.isPwm ? 50 : 100,
                      );
                    }}
                  />
                  <Select
                    label="Precedence"
                    data={OUTPUT_ACTION_PRECEDENCE_VALUES.map((precedence) => ({
                      value: precedence,
                      label: precedence,
                    }))}
                    {...actionForm.getInputProps("precedence")}
                  />
                </SimpleGrid>
                {conflictingAutomations.length > 0 ? (
                  <Alert
                    color="yellow"
                    variant="light"
                    title="Potential precedence conflict"
                    mt="xs"
                  >
                    <Stack gap={4} ta="left">
                      <Text size="sm">
                        {conflictingAutomations.length === 1 ? (
                          <>
                            Another automation also controls{" "}
                            {selectedOutput?.name ?? "this output"} at{" "}
                            <PrecedenceText
                              precedence={actionForm.values.precedence}
                            />{" "}
                            precedence.
                          </>
                        ) : (
                          <>
                            Other automations also control{" "}
                            {selectedOutput?.name ?? "this output"} at{" "}
                            <PrecedenceText
                              precedence={actionForm.values.precedence}
                            />{" "}
                            precedence.
                          </>
                        )}
                      </Text>
                      {conflictingAutomations.map((action) => (
                        <Text key={action.automationId} size="sm">
                          {`- ${action.automationName}`}
                        </Text>
                      ))}
                      <Text size="sm">
                        If both automations request different states, neither
                        action will be applied.
                      </Text>
                    </Stack>
                  </Alert>
                ) : null}
                {selectedOutput?.isPwm ? (
                  <Stack gap="xs">
                    <Text fw={500} size="sm">
                      Target level
                    </Text>
                    <Slider
                      min={0}
                      max={100}
                      step={1}
                      label={(value) => `${value}%`}
                      marks={[
                        { value: 20, label: "20%" },
                        { value: 50, label: "50%" },
                        { value: 80, label: "80%" },
                      ]}
                      {...actionForm.getInputProps("value")}
                    />
                  </Stack>
                ) : (
                  <Group justify="space-between" wrap="nowrap">
                    <Text fw={500} size="sm">
                      Power state
                    </Text>
                    <Switch
                      size="xl"
                      onLabel="On"
                      offLabel="Off"
                      withThumbIndicator={false}
                      checked={actionForm.values.value === 100}
                      onChange={(event) => {
                        actionForm.setFieldValue(
                          "value",
                          event.target.checked ? 100 : 0,
                        );
                      }}
                    />
                  </Group>
                )}
              </Stack>
            </Paper>
          )
        ) : null}
        {actionForm.values.actionType === "output" ? (
          <Group justify="center" mt="xs">
            <Button type="submit" fullWidth>
              Save Action
            </Button>
          </Group>
        ) : null}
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
