import { Select } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { deviceZonesQuery } from "../../../requests/deviceZones";

interface DeviceZoneSelectProps {
  value: number | null;
  onChange: (zoneId: number | null) => void;
}

export default function DeviceZoneSelect({
  value,
  onChange,
}: DeviceZoneSelectProps) {
  const { data: zones = [] } = useQuery(deviceZonesQuery);

  return (
    <Select
      label="Zone"
      placeholder="Default"
      data={zones.map(({ id, name }) => ({ value: String(id), label: name }))}
      searchable
      clearable
      value={value === null ? null : String(value)}
      onChange={(id) => onChange(id === null ? null : Number(id))}
    />
  );
}
