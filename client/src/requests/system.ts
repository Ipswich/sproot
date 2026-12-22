import { SystemStatus } from "@sproot/system/SystemStatus";
import {
  SuccessResponse,
  ErrorResponse,
} from "@sproot/common/api/v2/Responses";
import { SERVER_URL, readDataAsync, requestAsync } from "./api";

export type SystemLogEvent = {
  timestamp: string;
  level: string;
  message: string;
  metadata?: Record<string, unknown>;
};

export type ApplicationSettings = Partial<{
  "sensors.data_retention": string | null;
  "outputs.data_retention": string | null;
  "system.backup_retention": string | null;
  "system.log_debug": boolean;
  "system.latitude": string | null;
  "system.longitude": string | null;
  "notifications.stale_after": string | null;
  "notifications.episode_retention": string | null;
  "notifications.max_delivery_age": string | null;
  "notifications.temperature_unit": "celsius" | "fahrenheit";
  "notifications.heartbeat_url": string | null;
}>;

export function getSystemLogStreamUrl(): string {
  return `${SERVER_URL}/api/v2/system/logs/stream`;
}

export async function powerOffAsync(): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/system/power-off`, {
    method: "POST",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error powering off: ${response}`);
  }
}

export async function pingAsync(): Promise<boolean> {
  try {
    const response = await fetch(`${SERVER_URL}/api/v2/ping`, {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function getSystemStatusAsync(): Promise<SystemStatus> {
  const response = await fetch(`${SERVER_URL}/api/v2/system/status`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching camera settings: ${response}`);
  }
  return readDataAsync(response);
}

export async function getApplicationSettingsAsync(): Promise<ApplicationSettings> {
  const settings = await requestAsync<ApplicationSettings | undefined>(
    "GET",
    "/settings",
    "Failed to load application settings.",
  );
  return settings ?? {};
}

export async function patchApplicationSettingsAsync(
  settings: ApplicationSettings,
): Promise<ApplicationSettings> {
  const saved = await requestAsync<ApplicationSettings | undefined>(
    "PATCH",
    "/settings",
    "Failed to update application settings.",
    settings,
  );
  return saved ?? settings;
}

export async function getBackupsListAsync(): Promise<string[]> {
  const response = await fetch(`${SERVER_URL}/api/v2/system/backups`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching backups list: ${response}`);
  }
  return readDataAsync(response);
}

export async function downloadBackupAsync(
  fileName: string,
): Promise<{ success: boolean }> {
  const downloadUrl = `${SERVER_URL}/api/v2/system/backups/download/${fileName}`;
  try {
    // Open in a hidden iframe to prevent opening a new tab
    const iframe = document.createElement("iframe");
    iframe.style.display = "none";
    document.body.appendChild(iframe);

    // Set the source to the download URL
    iframe.src = downloadUrl;

    // Clean up after a short delay to ensure download starts
    setTimeout(() => {
      document.body.removeChild(iframe);
    }, 5000);

    return { success: true };
  } catch (e) {
    console.error(`Error downloading timelapse archive:`, e);
    throw e;
  }
}

export async function uploadAndRestoreBackupAsync(
  file: File,
): Promise<SuccessResponse | ErrorResponse> {
  const response = await fetch(`${SERVER_URL}/api/v2/system/backups/restore`, {
    method: "POST",
    body: file,
    headers: {
      "Content-Type": "application/octet-stream",
    },
    mode: "cors",
    // credentials: "include",
  });
  const json = await response.json();
  if (!response.ok) {
    console.error(`Error uploading and restoring backup: ${response}`);
    return json as ErrorResponse;
  }
  return json as SuccessResponse;
}

export async function createBackupAsync(): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/system/backups/create`, {
    method: "POST",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error creating backup: ${response}`);
  }
  const result = (await response.json()) as SuccessResponse<void>;
  return result.content?.data;
}

export async function getBackupCreationStatusAsync(): Promise<{
  isGeneratingBackup: boolean;
}> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/system/backups/create/status`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching backup creation status: ${response}`);
  }
  return readDataAsync(response);
}
