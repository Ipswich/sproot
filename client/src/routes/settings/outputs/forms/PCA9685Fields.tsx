import { Stack, Switch } from "@mantine/core";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { Models } from "@sproot/common/outputs/Models";
import { useQuery } from "@tanstack/react-query";
import RequestErrorAlert from "../../../../components/RequestErrorAlert";
import { availableOutputDevicesQuery } from "../../../../requests/outputs";
import AddressPinFields from "../../shared/AddressPinFields";
import HostSelect from "../../shared/HostSelect";
import type { OutputFormState } from "../outputFormValues";
import FailsafeField from "./FailsafeField";

interface PCA9685FieldsProps {
  model: typeof Models.PCA9685 | typeof Models.ESP32_PCA9685;
  output: IOutputBase | undefined;
  form: OutputFormState;
}

/** The fields of a PCA9685 output, connected to Sproot itself or to an ESP32. */
export default function PCA9685Fields({
  model,
  output,
  form,
}: PCA9685FieldsProps) {
  const { subcontrollerId, address, pin, isPwm } = form.values;
  const hasHost = model === Models.ESP32_PCA9685;
  const devicesQuery = useQuery({
    ...availableOutputDevicesQuery(
      model,
      output === undefined,
      hasHost ? (subcontrollerId ?? undefined) : undefined,
    ),
    enabled: !hasHost || subcontrollerId !== null,
  });

  return (
    <>
      {hasHost ? (
        <HostSelect
          value={subcontrollerId}
          error={form.errors["subcontrollerId"]}
          onChange={(hostId) =>
            form.setValues({ subcontrollerId: hostId, address: "", pin: "" })
          }
        />
      ) : null}
      <AddressPinFields
        devices={devicesQuery.data ?? []}
        address={address}
        pin={pin || null}
        usesPin
        keepAddress={
          output !== undefined &&
          output.address === address &&
          output.subcontrollerId === subcontrollerId
        }
        error={form.errors["address"]}
        onChange={(newAddress, newPin) =>
          form.setValues({ address: newAddress, pin: newPin ?? "" })
        }
      />
      <RequestErrorAlert
        title="Could not load the available devices"
        error={devicesQuery.error}
      />
      <Stack pt="xs">
        <Switch
          label="Pwm-able"
          withThumbIndicator={false}
          {...form.getInputProps("isPwm", { type: "checkbox" })}
        />
        <Switch
          label="Invert PWM"
          withThumbIndicator={false}
          {...form.getInputProps("isInvertedPwm", { type: "checkbox" })}
          disabled={!isPwm}
        />
      </Stack>
      {hasHost ? (
        <FailsafeField
          isPwm={isPwm}
          value={form.values.failsafeValue}
          onChange={(value) => form.setFieldValue("failsafeValue", value)}
        />
      ) : null}
    </>
  );
}
