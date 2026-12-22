import {
  Alert,
  Collapse,
  Divider,
  Group,
  NumberInput,
  type NumberInputProps,
  Paper,
  SegmentedControl,
  Select,
  Space,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useForm, type UseFormReturnType } from "@mantine/form";
import { useQuery } from "@tanstack/react-query";
import { addTimeConditionAsync } from "../../../../requests/automations";
import { getApplicationSettingsAsync } from "../../../../requests/system";
import ConditionForm, { type ConditionFormProps } from "./ConditionForm";
import {
  type AnchorType,
  INITIAL_VALUES,
  type TimeConditionRequest,
  type TimeConditionValues,
  type TimeExpression,
  toTimeConditionRequest,
  validateTimeCondition,
} from "./timeConditionForm";
import TimeExpressionField from "./TimeExpressionField";
import { useAddCondition } from "./useAddCondition";
import { useSolarLunarTimes } from "./useSolarLunarTimes";

const COLLAPSE_TRANSITION = {
  transitionDuration: 220,
  transitionTimingFunction: "ease",
};

export default function TimeCondition({
  toggleAddNewCondition,
  automationId,
  groupType,
}: ConditionFormProps) {
  const settingsQuery = useQuery({
    queryKey: ["applicationSettings"],
    queryFn: () => getApplicationSettingsAsync(),
  });
  const latitude = settingsQuery.data?.["system.latitude"] ?? null;
  const longitude = settingsQuery.data?.["system.longitude"] ?? null;
  const dynamicEnabled = latitude !== null && longitude !== null;
  const solarLunarTimes = useSolarLunarTimes(latitude, longitude);

  const mutation = useAddCondition(
    automationId,
    (timeCondition: TimeConditionRequest) =>
      addTimeConditionAsync(automationId, groupType, timeCondition),
  );
  const form = useForm<TimeConditionValues>({
    initialValues: INITIAL_VALUES,
    validate: validateTimeCondition,
  });

  const timeFieldProps = (name: "start" | "end" | "clockAnchor") => ({
    value: form.values[name],
    onChange: (value: TimeExpression) => form.setFieldValue(name, value),
    error: form.errors[name],
    dynamicEnabled,
    solarLunarTimes,
  });

  return (
    <ConditionForm
      onSubmit={form.onSubmit((values) =>
        mutation.mutate(toTimeConditionRequest(values), {
          onSuccess: () => {
            form.reset();
            toggleAddNewCondition();
          },
        }),
      )}
      mutation={mutation}
      description="Set a time window, then decide whether the action runs continuously or on a repeating schedule."
      header={
        <>
          {!dynamicEnabled && (
            <Alert color="yellow" title="Dynamic time points are unavailable">
              Set latitude and longitude in System Settings to unlock solar and
              lunar events.
            </Alert>
          )}
          <SegmentedControl
            flex={1}
            value={form.values.windowType}
            onChange={(windowType) =>
              form.setValues({
                windowType,
                anchorType: windowType === "Between" ? "window" : "clock",
              })
            }
            data={["Once", "Between", "Always"]}
          />
        </>
      }
      footer={
        form.values.windowType === "Once" ? null : (
          <RepeatFields
            form={form}
            anchorProps={timeFieldProps("clockAnchor")}
          />
        )
      }
    >
      <Collapse
        expanded={form.values.windowType === "Between"}
        {...COLLAPSE_TRANSITION}
      >
        <TimeExpressionField
          label="Start time"
          required
          {...timeFieldProps("start")}
        />
        <Space h="12px" />
        <Divider variant="dashed" />
        <Space h="12px" />
        <TimeExpressionField
          label="End time"
          required
          {...timeFieldProps("end")}
        />
      </Collapse>
      <Collapse
        expanded={form.values.windowType === "Once"}
        {...COLLAPSE_TRANSITION}
      >
        <TimeExpressionField
          label="Run at"
          required
          {...timeFieldProps("start")}
        />
      </Collapse>
    </ConditionForm>
  );
}

function RepeatFields({
  form,
  anchorProps,
}: {
  form: UseFormReturnType<TimeConditionValues>;
  anchorProps: Omit<Parameters<typeof TimeExpressionField>[0], "label">;
}) {
  const { windowType, repeatMode, anchorType } = form.values;

  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="sm">
        <Text fw={600} size="sm">
          Repeat behavior
        </Text>
        <SegmentedControl
          data={["Continuous", "Periodic"]}
          {...form.getInputProps("repeatMode")}
        />
        <Collapse expanded={repeatMode === "Periodic"} {...COLLAPSE_TRANSITION}>
          <Stack gap="sm" pt={4}>
            <Group grow align="flex-start">
              <MinutesInput
                label="Period length"
                {...form.getInputProps("repeatInterval")}
              />
              <MinutesInput
                label="On duration"
                {...form.getInputProps("repeatDuration")}
              />
            </Group>
            <Select
              allowDeselect={false}
              label="Period anchor"
              data={[
                { value: "clock", label: "Time point" },
                { value: "fixed", label: "Fixed time" },
                {
                  value: "window",
                  label: "Window start",
                  disabled: windowType !== "Between",
                },
              ]}
              value={anchorType}
              onChange={(value) =>
                form.setFieldValue("anchorType", value as AnchorType)
              }
            />
            {anchorType === "clock" && (
              <TimeExpressionField
                label="Period anchor"
                withOffset={false}
                {...anchorProps}
              />
            )}
            {anchorType === "fixed" && (
              <TextInput
                type="datetime-local"
                aria-label="Fixed anchor"
                {...form.getInputProps("fixedAnchor")}
              />
            )}
          </Stack>
        </Collapse>
      </Stack>
    </Paper>
  );
}

function MinutesInput({ onChange, ...props }: NumberInputProps) {
  return (
    <NumberInput
      min={1}
      step={1}
      allowDecimal={false}
      clampBehavior="strict"
      suffix=" min"
      onChange={(value) => onChange?.(typeof value === "number" ? value : "")}
      {...props}
    />
  );
}
