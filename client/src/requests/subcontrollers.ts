import { SDBSubcontroller } from "@sproot/database/SDBSubcontroller";
import type {
  FirmwareManifest,
  FirmwareUpdateStatus,
} from "@sproot/common/esp32/FirmwareUpdate";
import type {
  IESP32Adoption,
  IESP32AdoptionRequest,
  ISubcontrollerConnectionStatus,
  ISubcontrollerHotspotPassword,
} from "@sproot/common/system/ISubcontroller";
import { SERVER_URL, readDataAsync, requestAsync } from "./api";

export async function getSubcontrollerAsync(): Promise<{
  recognized: SDBSubcontroller[];
  unrecognized: {
    name: string;
    hostName: string;
    address: string | string[];
  }[];
}> {
  const response = await fetch(`${SERVER_URL}/api/v2/subcontrollers`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching subcontrollers: ${response}`);
  }
  return readDataAsync(response);
}

export async function getSubcontrollerConnectionStatusAsync(
  id: number,
): Promise<ISubcontrollerConnectionStatus> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/${id}/connection-status`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching subcontrollers: ${response}`);
  }
  return readDataAsync(response);
}

/** Creates or updates the subcontroller for a device read over USB, and returns the settings to provision it with. */
export async function adoptESP32Async(
  device: IESP32AdoptionRequest,
): Promise<IESP32Adoption> {
  return requestAsync(
    "POST",
    "/subcontrollers/esp32/adopt",
    "Sproot could not adopt the device.",
    device,
  );
}

/** Tells Sproot the device accepted the hotspot password from adoption, so it becomes the one Sproot shows. */
export async function confirmESP32ProvisionedAsync(
  id: number,
  apPassword: string,
): Promise<void> {
  await requestAsync(
    "POST",
    `/subcontrollers/${id}/esp32/provisioned`,
    "Sproot could not record the new hotspot password.",
    { apPassword },
  );
}

export async function getSubcontrollerHotspotPasswordAsync(
  id: number,
): Promise<ISubcontrollerHotspotPassword> {
  return requestAsync(
    "GET",
    `/subcontrollers/${id}/hotspot-password`,
    "Could not read the hotspot password.",
  );
}

export async function updateSubcontrollerAsync(device: {
  id: number;
  name: string;
}): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/${device.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(device),
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error updating subcontroller: ${response}`);
  }
}

export async function getFirmwareManifestAsync(): Promise<FirmwareManifest> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/firmware/esp32/manifest`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(
      `Error fetching subcontroller firmware manifest: ${response}`,
    );
  }
  return readDataAsync(response);
}

/** Starts a firmware update over the network. Throws an ApiError with the server's explanation when it can't. */
export async function triggerSubcontrollerFirmwareUpdateAsync(
  id: number,
): Promise<FirmwareUpdateStatus> {
  const { update } = await requestAsync<{
    message: string;
    update: FirmwareUpdateStatus;
  }>(
    "POST",
    `/subcontrollers/firmware/esp32/ota-update/${id}`,
    "The update could not start.",
  );
  return update;
}

export async function getSubcontrollerFirmwareUpdateStatusAsync(
  id: number,
): Promise<FirmwareUpdateStatus> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/firmware/esp32/ota-update/${id}`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching the firmware update status: ${response}`);
  }
  return readDataAsync(response);
}

export async function deleteSubcontrollerAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/subcontrollers/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting subcontroller: ${response}`);
  }
}

export type FirmwareFile =
  "binary" | "bootloader" | "partitions" | "application";

export async function getFirmwareFileAsync(
  file: FirmwareFile,
): Promise<Uint8Array> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/firmware/esp32/${file}`,
    { method: "GET", mode: "cors" },
  );
  if (!response.ok) {
    throw new Error(
      `Error fetching esp32 ${file}: ${response.status} ${response.statusText}`,
    );
  }
  return new Uint8Array(await response.arrayBuffer());
}
