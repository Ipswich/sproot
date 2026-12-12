import { Select, Stack, Switch } from "@mantine/core";
import { UseFormReturnType } from "@mantine/form";
import { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { Fragment, useEffect, useState, useMemo } from "react";
import { OutputFormValues } from "../OutputSettings";
import { useQuery } from "@tanstack/react-query";
import { getAvailableDevicesAsync } from "../../../../requests/requests_v2";

interface PCA9685FormProps {
  selectedOutput?: IOutputBase;
  form: UseFormReturnType<OutputFormValues>;
}

export default function PCA9685Form({
  selectedOutput,
  form,
}: PCA9685FormProps) {
  const [isPwm, setIsPwm] = useState(selectedOutput?.isPwm ?? false);
  const filterUsed = selectedOutput === undefined;
  const getDevices = useQuery({
    queryKey: ["pca9685-output-devices", filterUsed],
    queryFn: () => getAvailableDevicesAsync("PCA9685", undefined, filterUsed),
  });
  const devices = useMemo(() => getDevices.data ?? [], [getDevices.data]);
  const selectedDevice = devices.find(
    (device) => device.address === form.values.address,
  );
  const pinOptions = (selectedDevice?.pins ?? []).map((pin) => ({
    label: pin,
    value: pin,
  }));
  const keepsSavedAddress =
    selectedOutput !== undefined &&
    form.values.model === selectedOutput.model &&
    form.values.address === selectedOutput.address;

  useEffect(() => {
    const [firstDevice] = devices;
    if (!firstDevice) {
      return;
    }

    if (!selectedDevice) {
      if (keepsSavedAddress) {
        return;
      }
      form.setFieldValue("address", firstDevice.address);
      form.setFieldValue("pin", firstDevice.pins?.[0] ?? "");
      return;
    }

    if (!(selectedDevice.pins ?? []).includes(form.values.pin)) {
      form.setFieldValue("pin", selectedDevice.pins?.[0] ?? "");
    }
  }, [devices, selectedDevice, keepsSavedAddress, form, form.values.pin]);

  return (
    <Fragment>
      <Select
        label="Address"
        data={devices.map((device) => ({
          label: device.address,
          value: device.address,
        }))}
        required
        {...form.getInputProps("address")}
        value={form.values.address || null}
        onChange={(value) => {
          form.setFieldValue("address", value ?? "");
          const device = devices.find(
            (candidate) => candidate.address === value,
          );
          form.setFieldValue("pin", device?.pins?.[0] ?? "");
        }}
      />
      <Select
        required
        label="Pin"
        data={pinOptions}
        {...form.getInputProps("pin")}
        value={form.values.pin || null}
        onChange={(value) => form.setFieldValue("pin", value ?? "")}
      />
      <Stack pt="xs">
        <Switch
          label="Pwm-able"
          defaultChecked={selectedOutput?.isPwm ?? false}
          withThumbIndicator={false}
          {...form.getInputProps("isPwm")}
          onChange={() => {
            setIsPwm(!isPwm);
            form.setFieldValue("isPwm", !isPwm);
          }}
        />
        <Switch
          label="Invert PWM"
          defaultChecked={selectedOutput?.isInvertedPwm ?? false}
          withThumbIndicator={false}
          {...form.getInputProps("isInvertedPwm")}
          disabled={!isPwm}
        />
      </Stack>
    </Fragment>
  );
}
