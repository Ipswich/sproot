import { useQuery } from "@tanstack/react-query";
import { outputsQuery } from "../../../requests/outputs";
import DeviceSettings from "../shared/DeviceSettings";
import OutputForm from "./OutputForm";

export default function OutputSettings() {
  const devicesQuery = useQuery({ ...outputsQuery, refetchInterval: 60000 });

  return (
    <DeviceSettings
      kind="Output"
      description="Manage your output hardware configuration and zone organization."
      devicesQuery={devicesQuery}
      renderForm={(output, onDone) => (
        <OutputForm key={output?.id} output={output} onDone={onDone} />
      )}
    />
  );
}
