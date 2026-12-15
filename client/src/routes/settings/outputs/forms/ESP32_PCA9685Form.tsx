import {
  Input,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Switch,
} from "@mantine/core";
import { UseFormReturnType } from "@mantine/form";
import { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { Fragment, useEffect, useState, useMemo } from "react";
import { OutputFormValues } from "../OutputSettings";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { useQuery } from "@tanstack/react-query";
import { getAvailableDevicesAsync } from "../../../../requests/requests_v2";

interface ESP32_PCA9685FormProps {
  selectedOutput?: IOutputBase;
  subcontrollers: SDBSubcontroller[];
  form: UseFormReturnType<OutputFormValues>;
}

export default function ESP32_PCA9685Form({
  selectedOutput,
  subcontrollers,
  form,
}: ESP32_PCA9685FormProps) {
  const [isPwm, setIsPwm] = useState(selectedOutput?.isPwm ?? false);
  const failsafeValue = form.values.failsafeValue;
  const failsafeMode =
    failsafeValue === null ? "hold" : failsafeValue ? "value" : "off";
  const [failsafeInput, setFailsafeInput] = useState<string | number>(
    failsafeValue || 100,
  );
  const filterUsed = selectedOutput === undefined;
  const getDevices = useQuery({
    queryKey: [
      "esp32-pca9685-output-devices",
      form.values.subcontrollerId,
      filterUsed,
    ],
    queryFn: () =>
      getAvailableDevicesAsync(
        "ESP32_PCA9685",
        undefined,
        filterUsed,
        form.values.subcontrollerId ?? undefined,
      ),
    enabled: form.values.subcontrollerId != null,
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
    form.values.subcontrollerId === selectedOutput.subcontrollerId &&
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
        label="Host"
        placeholder="Select Device"
        data={subcontrollers.map((device: SDBSubcontroller) => ({
          value: String(device.id),
          label: device.name,
        }))}
        {...form.getInputProps("subcontrollerId")}
        value={
          form.values.subcontrollerId != null
            ? String(form.values.subcontrollerId)
            : null
        }
        onChange={(val) => {
          form.setFieldValue(
            "subcontrollerId",
            val !== null ? parseInt(val, 10) : undefined,
          );
          form.setFieldValue("address", "");
          form.setFieldValue("pin", "");
        }}
        required
      />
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
      <Fragment>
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
        <Input.Wrapper
          label="Failsafe"
          description="What the output does when the device hears nothing from Sproot for 60 seconds"
          error={form.errors["failsafeValue"]}
        >
          <SegmentedControl
            fullWidth
            mt={4}
            data={[
              { label: "Off", value: "off" },
              { label: isPwm ? "Set value" : "On", value: "value" },
              { label: "Hold", value: "hold" },
            ]}
            value={failsafeMode}
            onChange={(mode) => {
              form.setFieldValue(
                "failsafeValue",
                mode === "hold" ? null : mode === "off" ? 0 : 100,
              );
              setFailsafeInput(100);
            }}
          />
        </Input.Wrapper>
        {isPwm && failsafeMode === "value" && (
          <NumberInput
            label="Failsafe value"
            maw={160}
            min={1}
            max={100}
            suffix="%"
            allowDecimal={false}
            allowNegative={false}
            clampBehavior="blur"
            value={failsafeInput}
            onChange={(value) => {
              setFailsafeInput(value);
              if (typeof value === "number" && value >= 1 && value <= 100) {
                form.setFieldValue("failsafeValue", value);
              }
            }}
            onBlur={() => setFailsafeInput(form.values.failsafeValue ?? 100)}
          />
        )}
      </Fragment>
    </Fragment>
  );
}
