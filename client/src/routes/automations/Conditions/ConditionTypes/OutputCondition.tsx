import { Select, Slider, Stack, Text } from "@mantine/core";
import { useForm } from "@mantine/form";
import type { ConditionOperator } from "@sproot/common/automation/ConditionTypes";
import { addOutputConditionAsync } from "../../../../requests/automations";
import { holdTimeError } from "../conditionOptions";
import { HoldTimeInput, OperatorSelect } from "./comparisonFields";
import ConditionForm, { type ConditionFormProps } from "./ConditionForm";
import { useAddCondition } from "./useAddCondition";

interface OutputConditionValues {
  outputId: string;
  operator: ConditionOperator;
  comparisonValue: number;
  comparisonLookback: number;
}

export default function OutputCondition({
  toggleAddNewCondition,
  automationId,
  groupType,
  outputs,
}: ConditionFormProps & { outputs: { id: number; name: string }[] }) {
  const mutation = useAddCondition(
    automationId,
    (values: OutputConditionValues) =>
      addOutputConditionAsync(
        automationId,
        groupType,
        values.operator,
        values.comparisonValue,
        values.comparisonLookback || null,
        values.outputId,
      ),
  );

  const form = useForm<OutputConditionValues>({
    initialValues: {
      outputId: String(outputs[0]!.id),
      operator: "less",
      comparisonValue: 50,
      comparisonLookback: 0,
    },
    validate: { comparisonLookback: holdTimeError },
  });

  return (
    <ConditionForm
      onSubmit={form.onSubmit((values) =>
        mutation.mutate(values, {
          onSuccess: () => {
            form.reset();
            toggleAddNewCondition();
          },
        }),
      )}
      mutation={mutation}
      description="Watch an output's current level or state and only trigger after it stays there long enough."
    >
      <Select
        required
        allowDeselect={false}
        label="Output"
        data={outputs.map(({ id, name }) => ({
          label: name,
          value: String(id),
        }))}
        {...form.getInputProps("outputId")}
      />
      <OperatorSelect {...form.getInputProps("operator")} />
      <Stack gap="xs">
        <Text fw={500} size="sm">
          Target output level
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
          {...form.getInputProps("comparisonValue")}
        />
      </Stack>
      <HoldTimeInput {...form.getInputProps("comparisonLookback")} />
    </ConditionForm>
  );
}
