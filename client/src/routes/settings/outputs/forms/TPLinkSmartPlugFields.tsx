import { Select } from "@mantine/core";
import type { AvailableDevice } from "@sproot/common/outputs/AvailableDevice";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { Models } from "@sproot/common/outputs/Models";
import { useQuery } from "@tanstack/react-query";
import RequestErrorAlert from "../../../../components/RequestErrorAlert";
import { availableOutputDevicesQuery } from "../../../../requests/outputs";
import type { OutputFormState } from "../outputFormValues";

const plugIdOf = ({ externalId, address }: AvailableDevice) =>
  externalId ?? address;

interface TPLinkSmartPlugFieldsProps {
  output: IOutputBase | undefined;
  form: OutputFormState;
}

export default function TPLinkSmartPlugFields({
  output,
  form,
}: TPLinkSmartPlugFieldsProps) {
  const devicesQuery = useQuery(
    availableOutputDevicesQuery(Models.TPLINK_SMART_PLUG, output === undefined),
  );
  const plugs = devicesQuery.data ?? [];
  const options = plugs.map((plug) => ({
    label: plug.alias ?? plugIdOf(plug),
    value: plugIdOf(plug),
  }));
  const isSavedPlugMissing =
    output && !plugs.some((plug) => plugIdOf(plug) === output.pin);

  return (
    <>
      <Select
        required
        searchable
        allowDeselect={false}
        label="Plug ID"
        data={
          isSavedPlugMissing
            ? [{ label: output.pin, value: output.pin }, ...options]
            : options
        }
        value={form.values.pin}
        error={form.errors["address"]}
        onChange={(plugId) => {
          const plug = plugs.find(
            (candidate) => plugIdOf(candidate) === plugId,
          );
          if (plug) {
            form.setValues({ pin: plugIdOf(plug), address: plug.address });
          }
        }}
      />
      <RequestErrorAlert
        title="Could not load the available plugs"
        error={devicesQuery.error}
      />
    </>
  );
}
