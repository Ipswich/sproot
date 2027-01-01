import type {
  ConditionOperator,
  Output,
  OutputConditionMetric,
} from "@sproot/common/api/v2/Schemas";
import {
  Box,
  Group,
  Input,
  NumberInput,
  SegmentedControl,
  Select,
  Slider,
  Stack,
  Text,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { addOutputConditionAsync } from "../../../../requests/automations";
import PartialBadge from "../../../common/PartialBadge";
import { holdTimeError } from "../conditionOptions";
import { HoldTimeInput, OperatorSelect } from "./comparisonFields";
import ConditionForm, { type ConditionFormProps } from "./ConditionForm";
import { useAddCondition } from "./useAddCondition";

export interface OutputOption {
  id: number;
  name: string;
  power: Output["power"];
}

interface OutputConditionValues {
  outputId: string;
  metric: OutputConditionMetric;
  operator: ConditionOperator;
  level: number;
  /** A string while the typed number has extra zeros, such as "05" or "21.50". */
  watts: number | string;
  comparisonLookback: number | string;
}

const METRIC_OPTIONS: { value: OutputConditionMetric; label: string }[] = [
  { value: "value", label: "Level" },
  { value: "watts", label: "Power" },
];

export default function OutputCondition({
  toggleAddNewCondition,
  automationId,
  groupType,
  outputs,
}: ConditionFormProps & { outputs: OutputOption[] }) {
  const mutation = useAddCondition(
    automationId,
    (values: OutputConditionValues) =>
      addOutputConditionAsync(
        automationId,
        groupType,
        values.operator,
        values.metric === "watts" ? Number(values.watts) : values.level,
        Number(values.comparisonLookback) || null,
        Number(values.outputId),
        values.metric,
      ),
  );

  const form = useForm<OutputConditionValues>({
    initialValues: {
      outputId: String(outputs[0]!.id),
      metric: "value",
      operator: "less",
      level: 50,
      watts: 5,
      comparisonLookback: 0,
    },
    validate: {
      comparisonLookback: (minutes) => holdTimeError(Number(minutes)),
    },
  });

  const power =
    outputs.find(({ id }) => String(id) === form.values.outputId)?.power ??
    null;
  const metric = power === null ? "value" : form.values.metric;

  return (
    <ConditionForm
      onSubmit={form.onSubmit((values) =>
        mutation.mutate(
          { ...values, metric },
          {
            onSuccess: () => {
              form.reset();
              toggleAddNewCondition();
            },
          },
        ),
      )}
      mutation={mutation}
      description="Compare an output's level or power against a threshold, with an optional hold time."
    >
      <Group align="flex-end" gap="xs">
        <Box flex={1}>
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
        </Box>
        {metric === "watts" ? (
          <Box pb={6}>
            <PartialBadge power={power} />
          </Box>
        ) : null}
      </Group>
      {power === null ? null : (
        <Input.Wrapper label="Measurement" labelElement="div">
          <SegmentedControl
            fullWidth
            aria-label="Measurement"
            data={METRIC_OPTIONS}
            {...form.getInputProps("metric")}
          />
        </Input.Wrapper>
      )}
      <OperatorSelect {...form.getInputProps("operator")} />
      {metric === "watts" ? (
        <NumberInput
          required
          label="Target value"
          min={0}
          max={99999}
          decimalScale={3}
          suffix=" W"
          {...form.getInputProps("watts")}
        />
      ) : (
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
            {...form.getInputProps("level")}
          />
        </Stack>
      )}
      <HoldTimeInput {...form.getInputProps("comparisonLookback")} />
    </ConditionForm>
  );
}
