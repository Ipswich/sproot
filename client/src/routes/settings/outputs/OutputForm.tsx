import { NumberInput, Select, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { Models } from "@sproot/common/outputs/Models";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import {
  addOutputAsync,
  deleteOutputAsync,
  outputsQuery,
  supportedOutputModelsQuery,
  updateOutputAsync,
} from "../../../requests/outputs";
import { randomDefaultColor } from "../../../utils/randomDefaultColor";
import DeviceForm from "../shared/DeviceForm";
import DeviceZoneSelect from "../shared/DeviceZoneSelect";
import { deviceValidation, validateAddress } from "../shared/deviceValidation";
import { useDeviceMutation } from "../shared/useDeviceMutation";
import OutputGroupFields from "./forms/OutputGroupFields";
import PCA9685Fields from "./forms/PCA9685Fields";
import TPLinkSmartPlugFields from "./forms/TPLinkSmartPlugFields";
import {
  type OutputFormValues,
  getOutputFormValues,
  toOutputSettings,
} from "./outputFormValues";

interface OutputFormProps {
  /** The output to edit, or undefined to add one. */
  output: IOutputBase | undefined;
  onDone: () => void;
}

export default function OutputForm({ output, onDone }: OutputFormProps) {
  const { data: outputs = {} } = useQuery(outputsQuery);
  const modelsQuery = useQuery(supportedOutputModelsQuery);
  const [addedId, setAddedId] = useState<number>();
  const id = output?.id ?? addedId;

  const form = useForm<OutputFormValues>({
    initialValues: getOutputFormValues(output, outputs, randomDefaultColor),
    validate: {
      ...deviceValidation,
      subcontrollerId: (value, { model }) =>
        model === Models.ESP32_PCA9685 && value === null
          ? "Must be a valid subcontroller"
          : null,
      address: (value, { model }) =>
        model === Models.OUTPUT_GROUP ? null : validateAddress(value),
      automationTimeout: (value, { model }) =>
        model === Models.OUTPUT_GROUP ||
        (typeof value === "number" && value >= 0 && value <= 999999999)
          ? null
          : "Must be between 0 and 999999999",
    },
  });
  const { model } = form.values;

  const save = useDeviceMutation(
    outputsQuery.queryKey,
    async (values: OutputFormValues) => {
      const settings = toOutputSettings(values);
      let savedId = id;
      if (savedId === undefined) {
        savedId = (await addOutputAsync(settings)).id;
        setAddedId(savedId);
      } else {
        await updateOutputAsync(savedId, settings);
      }
      if (values.model === Models.OUTPUT_GROUP) {
        await moveGroupMembersAsync(savedId, values.groupedOutputIds, outputs);
      }
    },
  );
  const remove = useDeviceMutation(outputsQuery.queryKey, deleteOutputAsync);

  return (
    <DeviceForm
      title={output ? (output.name ?? "Output details") : "New output"}
      description={
        output
          ? "Update hardware mapping, timing behavior, and output grouping for this device."
          : "Add an output, assign its model and zone, and then connect it to an available hardware target."
      }
      submitLabel={output ? "Update Output" : "Add Output"}
      colorProps={form.getInputProps("color")}
      onSubmit={form.onSubmit((values) =>
        save.mutate(values, { onSuccess: onDone }),
      )}
      save={save}
      remove={remove}
      onDelete={
        output && (() => remove.mutate(output.id, { onSuccess: onDone }))
      }
    >
      <TextInput
        maxLength={64}
        label="Name"
        placeholder={output?.name || "Output #1"}
        {...form.getInputProps("name")}
      />
      <Select
        label="Model"
        placeholder="Model name"
        data={Object.entries(modelsQuery.data ?? {}).map(([value, label]) => ({
          value,
          label,
        }))}
        allowDeselect={false}
        required
        disabled={id !== undefined}
        {...form.getInputProps("model")}
      />
      <RequestErrorAlert
        title="Could not load the models"
        error={modelsQuery.error}
      />
      {model !== Models.OUTPUT_GROUP ? (
        <NumberInput
          min={0}
          max={999999999}
          step={1}
          label="Automation Timeout"
          suffix=" seconds"
          placeholder="60 seconds"
          stepHoldDelay={500}
          stepHoldInterval={(t) => Math.max(1000 / t ** 2, 15)}
          required
          {...form.getInputProps("automationTimeout")}
        />
      ) : null}
      <DeviceZoneSelect
        value={form.values.deviceZoneId}
        onChange={(zoneId) => form.setFieldValue("deviceZoneId", zoneId)}
      />
      {model === Models.PCA9685 || model === Models.ESP32_PCA9685 ? (
        <PCA9685Fields key={model} model={model} output={output} form={form} />
      ) : model === Models.TPLINK_SMART_PLUG ? (
        <TPLinkSmartPlugFields output={output} form={form} />
      ) : model === Models.OUTPUT_GROUP ? (
        <OutputGroupFields groupId={id} outputs={outputs} form={form} />
      ) : null}
    </DeviceForm>
  );
}

async function moveGroupMembersAsync(
  groupId: number,
  memberIds: number[],
  outputs: Record<string, IOutputBase>,
) {
  await Promise.all(
    Object.values(outputs)
      .filter(({ model }) => model !== Models.OUTPUT_GROUP)
      .flatMap(({ id, parentOutputId }) => {
        const isMember = memberIds.includes(id);
        if (isMember === (parentOutputId === groupId)) {
          return [];
        }
        return updateOutputAsync(id, {
          parentOutputId: isMember ? groupId : null,
        });
      }),
  );
}
