import { SDBDeviceZone } from "@sproot/database/SDBDeviceZone";
import { SERVER_URL, readDataAsync } from "./api";

export async function getDeviceZonesAsync(): Promise<SDBDeviceZone[]> {
  const response = await fetch(`${SERVER_URL}/api/v2/device-zones`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });

  if (!response.ok) {
    console.error(`Error fetching device zones: ${response}`);
    return [];
  }
  return readDataAsync(response);
}

export async function addDeviceZoneAsync(name: string): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/device-zones`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding device zone: ${response}`);
  }
}

export async function updateDeviceZoneAsync(
  group: SDBDeviceZone,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/device-zones/${group.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: group.name }),
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error updating device zone: ${response}`);
  }
}

export async function deleteDeviceZoneAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/device-zones/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting device zone: ${response}`);
  }
}
