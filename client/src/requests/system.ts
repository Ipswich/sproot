import { apiFetch } from "./apiFetch";
import { SystemStatus } from "@sproot/system/SystemStatus";
import { queryOptions } from "@tanstack/react-query";
import { SERVER_URL, requestAsync } from "./api";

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
  await requestAsync("POST", "/system/power-off", "Error restarting");
}

export async function pingAsync(): Promise<boolean> {
  try {
    const response = await apiFetch(`${SERVER_URL}/api/v2/ping`, {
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
  return requestAsync(
    "GET",
    "/system/status",
    "Error fetching the system status",
  );
}

export async function getApplicationSettingsAsync(): Promise<ApplicationSettings> {
  const settings = await requestAsync<ApplicationSettings | undefined>(
    "GET",
    "/settings",
    "Failed to load application settings.",
  );
  return settings ?? {};
}

export const applicationSettingsQuery = queryOptions({
  queryKey: ["applicationSettings"],
  queryFn: () => getApplicationSettingsAsync(),
});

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
  return requestAsync("GET", "/system/backups", "Error fetching the backups");
}

/** Starts the download in a hidden frame, so that no tab is opened for it. */
export function downloadBackup(fileName: string): void {
  const iframe = document.createElement("iframe");
  iframe.style.display = "none";
  iframe.src = `${SERVER_URL}/api/v2/system/backups/download/${encodeURIComponent(fileName)}`;
  document.body.appendChild(iframe);
  setTimeout(() => iframe.remove(), 5000);
}

/** Uploads a backup. The server restarts to restore it when the file is valid. */
export async function uploadAndRestoreBackupAsync(file: File): Promise<void> {
  await requestAsync(
    "POST",
    "/system/backups/restore",
    "Error restoring the backup",
    file,
  );
}

export async function createBackupAsync(): Promise<void> {
  await requestAsync(
    "POST",
    "/system/backups/create",
    "Error creating a backup",
  );
}

export async function getBackupCreationStatusAsync(): Promise<{
  isGeneratingBackup: boolean;
}> {
  return requestAsync(
    "GET",
    "/system/backups/create/status",
    "Error fetching the backup status",
  );
}
