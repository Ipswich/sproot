import type { ConditionOperator } from "@sproot/common/api/v2/Schemas";
import { Select, SimpleGrid } from "@mantine/core";
import { useForm } from "@mantine/form";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { convertFahrenheitToCelsius } from "@sproot/common/utility/DisplayFormats";
import SignedNumberInput from "../../../../components/SignedNumberInput";
import { addSensorConditionAsync } from "../../../../requests/automations";
import { holdTimeError, usesFahrenheit } from "../conditionOptions";
import { HoldTimeInput, OperatorSelect } from "./comparisonFields";
import ConditionForm, { type ConditionFormProps } from "./ConditionForm";
import { useAddCondition } from "./useAddCondition";

interface SensorOption {
  id: number;
  units: Partial<Record<ReadingType, string>>;
  name: string;
}

interface SensorConditionValues {
  sensorId: string;
  readingType: ReadingType;
  operator: ConditionOperator;
  /** A string while the typed number has extra zeros, such as "05" or "21.50". */
  comparisonValue: number | string;
  comparisonLookback: number | string;
}

const readingTypesOf = (sensor: SensorOption) =>
  Object.keys(sensor.units) as ReadingType[];

const isFahrenheitReading = (readingType: ReadingType) =>
  readingType === ReadingType.temperature && usesFahrenheit();

export default function SensorCondition({
  toggleAddNewCondition,
  automationId,
  groupType,
  sensors,
}: ConditionFormProps & { sensors: SensorOption[] }) {
  const mutation = useAddCondition(
    automationId,
    (values: SensorConditionValues) =>
      addSensorConditionAsync(
        automationId,
        groupType,
        values.operator,
        isFahrenheitReading(values.readingType)
          ? (convertFahrenheitToCelsius(Number(values.comparisonValue)) ?? 0)
          : Number(values.comparisonValue),
        Number(values.comparisonLookback) || null,
        Number(values.sensorId),
        values.readingType,
      ),
  );

  const form = useForm<SensorConditionValues>({
    initialValues: {
      sensorId: String(sensors[0]!.id),
      readingType: readingTypesOf(sensors[0]!)[0]!,
      operator: "less",
      comparisonValue: 0,
      comparisonLookback: 0,
    },
    validate: {
      comparisonLookback: (minutes) => holdTimeError(Number(minutes)),
    },
  });

  const findSensor = (id: string) =>
    sensors.find((sensor) => String(sensor.id) === id)!;
  const selectedSensor = findSensor(form.values.sensorId);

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
      description="Compare a sensor reading against a threshold, with an optional hold time."
    >
      <Select
        required
        allowDeselect={false}
        label="Sensor"
        data={sensors.map(({ id, name }) => ({
          label: name,
          value: String(id),
        }))}
        {...form.getInputProps("sensorId")}
        onChange={(sensorId) => {
          form.setFieldValue("sensorId", sensorId!);
          const readingTypes = readingTypesOf(findSensor(sensorId!));
          if (!readingTypes.includes(form.values.readingType)) {
            form.setFieldValue("readingType", readingTypes[0]!);
          }
        }}
      />
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
        <Select
          required
          allowDeselect={false}
          label="Reading type"
          data={readingTypesOf(selectedSensor).map((readingType) => ({
            label: readingType.charAt(0).toUpperCase() + readingType.slice(1),
            value: readingType,
          }))}
          {...form.getInputProps("readingType")}
        />
        <OperatorSelect {...form.getInputProps("operator")} />
      </SimpleGrid>
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
        <SignedNumberInput
          required
          label="Target value"
          step={1}
          decimalScale={3}
          stepHoldDelay={500}
          stepHoldInterval={(t) => Math.max(1000 / t ** 2, 15)}
          suffix={
            isFahrenheitReading(form.values.readingType)
              ? "°F"
              : selectedSensor.units[form.values.readingType]!
          }
          {...form.getInputProps("comparisonValue")}
        />
        <HoldTimeInput {...form.getInputProps("comparisonLookback")} />
      </SimpleGrid>
    </ConditionForm>
  );
}
