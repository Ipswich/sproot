import { Select, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import type { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { useQuery } from "@tanstack/react-query";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import {
  addSensorAsync,
  availableSensorDevicesQuery,
  deleteSensorAsync,
  sensorsQuery,
  supportedSensorModelsQuery,
  updateSensorAsync,
} from "../../../requests/sensors";
import { randomDefaultColor } from "../../../utils/randomDefaultColor";
import AddressPinFields from "../shared/AddressPinFields";
import DeviceForm from "../shared/DeviceForm";
import DeviceZoneSelect from "../shared/DeviceZoneSelect";
import { deviceValidation, validateAddress } from "../shared/deviceValidation";
import HostSelect from "../shared/HostSelect";
import { useDeviceMutation } from "../shared/useDeviceMutation";
import { usesHost, usesPin } from "./sensorModels";

interface SensorFormValues {
  name: string;
  color: string;
  model: ISensorBase["model"] | "";
  subcontrollerId: number | null;
  address: string;
  pin: string | null;
  deviceZoneId: number | null;
}

interface SensorFormProps {
  /** The sensor to edit, or undefined to add one. */
  sensor: ISensorBase | undefined;
  onDone: () => void;
}

export default function SensorForm({ sensor, onDone }: SensorFormProps) {
  const modelsQuery = useQuery(supportedSensorModelsQuery);

  const form = useForm<SensorFormValues>({
    initialValues: {
      name: sensor?.name ?? "",
      color: sensor?.color ?? randomDefaultColor(),
      model: sensor?.model ?? "",
      subcontrollerId: sensor?.subcontrollerId ?? null,
      address: sensor?.address ?? "",
      pin: sensor?.pin ?? null,
      deviceZoneId: sensor?.deviceZoneId ?? null,
    },
    validate: {
      ...deviceValidation,
      subcontrollerId: (value, { model }) =>
        usesHost(model) && value === null
          ? "Must be a valid subcontroller"
          : null,
      address: validateAddress,
    },
  });
  const { model, address, pin } = form.values;
  const hostId = usesHost(model) ? form.values.subcontrollerId : null;

  const devicesQuery = useQuery({
    ...availableSensorDevicesQuery(
      model,
      sensor === undefined,
      hostId ?? undefined,
    ),
    enabled: model !== "" && (!usesHost(model) || hostId !== null),
  });

  const save = useDeviceMutation(
    sensorsQuery.queryKey,
    (values: SensorFormValues) => {
      const settings = {
        ...values,
        model: values.model as ISensorBase["model"],
        subcontrollerId: usesHost(values.model) ? values.subcontrollerId : null,
        pin: usesPin(values.model) ? values.pin : null,
      };
      return sensor
        ? updateSensorAsync(sensor.id, settings)
        : addSensorAsync(settings);
    },
  );
  const remove = useDeviceMutation(sensorsQuery.queryKey, deleteSensorAsync);

  return (
    <DeviceForm
      title={sensor?.name ?? "New sensor"}
      description={
        sensor
          ? "Update identification, zone, and hardware mapping for this sensor."
          : "Add a sensor, choose its model and zone, then map it to an available hardware target."
      }
      submitLabel={sensor ? "Update Sensor" : "Add Sensor"}
      colorProps={form.getInputProps("color")}
      onSubmit={form.onSubmit((values) =>
        save.mutate(values, { onSuccess: onDone }),
      )}
      save={save}
      remove={remove}
      onDelete={
        sensor && (() => remove.mutate(sensor.id, { onSuccess: onDone }))
      }
    >
      <TextInput
        maxLength={64}
        label="Name"
        placeholder={sensor?.name || "Thermometer #1"}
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
        {...form.getInputProps("model")}
      />
      <RequestErrorAlert
        title="Could not load the models"
        error={modelsQuery.error}
      />
      <DeviceZoneSelect
        value={form.values.deviceZoneId}
        onChange={(zoneId) => form.setFieldValue("deviceZoneId", zoneId)}
      />
      {usesHost(model) ? (
        <HostSelect
          value={hostId}
          error={form.errors["subcontrollerId"]}
          onChange={(subcontrollerId) =>
            form.setValues({ subcontrollerId, address: "", pin: null })
          }
        />
      ) : null}
      <AddressPinFields
        devices={devicesQuery.data ?? []}
        address={address}
        pin={pin}
        usesPin={usesPin(model)}
        keepAddress={
          sensor !== undefined &&
          sensor.model === model &&
          sensor.address === address &&
          sensor.subcontrollerId === form.values.subcontrollerId
        }
        error={form.errors["address"]}
        onChange={(newAddress, newPin) =>
          form.setValues({ address: newAddress, pin: newPin })
        }
      />
      <RequestErrorAlert
        title="Could not load the available devices"
        error={devicesQuery.error}
      />
    </DeviceForm>
  );
}
