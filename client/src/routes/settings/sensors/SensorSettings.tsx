import { useQuery } from "@tanstack/react-query";
import { sensorsQuery } from "../../../requests/sensors";
import DeviceSettings from "../shared/DeviceSettings";
import SensorForm from "./SensorForm";

export default function SensorSettings() {
  const devicesQuery = useQuery({ ...sensorsQuery, refetchInterval: 60000 });

  return (
    <DeviceSettings
      kind="Sensor"
      description="Manage your sensor hardware configuration and zone organization."
      devicesQuery={devicesQuery}
      renderForm={(sensor, onDone) => (
        <SensorForm key={sensor?.id} sensor={sensor} onDone={onDone} />
      )}
    />
  );
}
