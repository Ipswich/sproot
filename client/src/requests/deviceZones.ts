import type {
  DeviceZone,
  DeviceZoneCreate,
  DeviceZoneUpdate,
} from "@sproot/common/api/v2/Schemas";
import { queryOptions } from "@tanstack/react-query";
import { requestAsync } from "./api";

export async function getDeviceZonesAsync(): Promise<DeviceZone[]> {
  return requestAsync("GET", "/device-zones", "Error fetching device zones");
}

export const deviceZonesQuery = queryOptions({
  queryKey: ["device-zones"],
  queryFn: () => getDeviceZonesAsync(),
});

export async function addDeviceZoneAsync(name: string): Promise<void> {
  return requestAsync("POST", "/device-zones", "Error adding device zone", {
    name,
  } satisfies DeviceZoneCreate);
}

export async function updateDeviceZoneAsync(zone: DeviceZone): Promise<void> {
  return requestAsync(
    "PATCH",
    `/device-zones/${zone.id}`,
    "Error updating device zone",
    { name: zone.name } satisfies DeviceZoneUpdate,
  );
}

export async function deleteDeviceZoneAsync(id: number): Promise<void> {
  return requestAsync(
    "DELETE",
    `/device-zones/${id}`,
    "Error deleting device zone",
  );
}
