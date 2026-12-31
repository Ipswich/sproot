import { apiFetch } from "./apiFetch";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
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
import { queryOptions } from "@tanstack/react-query";
import { SERVER_URL, requestAsync } from "./api";

export async function getSubcontrollersAsync(): Promise<{
  recognized: SDBSubcontroller[];
  unrecognized: {
    name: string;
    hostName: string;
    address: string | string[];
  }[];
}> {
  return requestAsync(
    "GET",
    "/subcontrollers",
    "Error fetching subcontrollers",
  );
}

export const subcontrollersQuery = queryOptions({
  queryKey: ["subcontrollers"],
  queryFn: () => getSubcontrollersAsync(),
});

export async function getSubcontrollerConnectionStatusAsync(
  id: number,
): Promise<ISubcontrollerConnectionStatus> {
  return requestAsync(
    "GET",
    `/subcontrollers/${id}/connection-status`,
    "Error fetching the connection status",
  );
}

export const CONNECTION_STATUS_KEY = "subcontroller-connection-status";

export const connectionStatusQuery = (id: number) =>
  queryOptions({
    queryKey: [CONNECTION_STATUS_KEY, id],
    queryFn: () => getSubcontrollerConnectionStatusAsync(id),
    refetchInterval: 10000,
  });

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

export const HOTSPOT_PASSWORD_KEY = "subcontroller-hotspot-password";

export const hotspotPasswordQuery = (id: number) =>
  queryOptions({
    queryKey: [HOTSPOT_PASSWORD_KEY, id],
    queryFn: () => getSubcontrollerHotspotPasswordAsync(id),
  });

export async function renameSubcontrollerAsync(
  id: number,
  name: string,
): Promise<void> {
  return requestAsync(
    "PATCH",
    `/subcontrollers/${id}`,
    "Error updating subcontroller",
    { name },
  );
}

export async function getFirmwareManifestAsync(): Promise<FirmwareManifest> {
  return requestAsync(
    "GET",
    "/subcontrollers/firmware/esp32/manifest",
    "Error fetching the firmware version",
  );
}

export const firmwareManifestQuery = queryOptions({
  queryKey: ["firmware-manifest"],
  queryFn: () => getFirmwareManifestAsync(),
});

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
  return requestAsync(
    "GET",
    `/subcontrollers/firmware/esp32/ota-update/${id}`,
    "Error fetching the firmware update status",
  );
}

/** The progress of an update over the network, which is polled while one runs. */
export const firmwareUpdateQuery = (id: number) =>
  queryOptions({
    queryKey: ["subcontroller-firmware-update", id],
    queryFn: () => getSubcontrollerFirmwareUpdateStatusAsync(id),
    refetchInterval: (query) =>
      query.state.data?.state === "updating" ? 1000 : false,
  });

export async function deleteSubcontrollerAsync(id: number): Promise<void> {
  return requestAsync(
    "DELETE",
    `/subcontrollers/${id}`,
    "Error deleting subcontroller",
  );
}

export type FirmwareFile =
  "binary" | "bootloader" | "partitions" | "application";

export async function getFirmwareFileAsync(
  file: FirmwareFile,
): Promise<Uint8Array> {
  const response = await apiFetch(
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
