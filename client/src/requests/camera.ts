import { apiFetch } from "./apiFetch";
import { queryOptions } from "@tanstack/react-query";
import type {
  CameraCaptureTestQuery,
  CameraHealthTestQuery,
  CameraHealthTestResult,
  CameraSettings,
  CameraSettingsCreate,
  CameraSettingsUpdate,
  CameraStreamTestQuery,
  LatestImageQuery,
  TimelapseDay,
  TimelapseDownloadQuery,
} from "@sproot/common/api/v2/Schemas";
import { ErrorResponse } from "@sproot/common/api/v2/Responses";
import { SERVER_URL, getErrorMessage, queryBuilder, requestAsync } from "./api";

type CameraTestQuery = CameraCaptureTestQuery &
  CameraStreamTestQuery &
  CameraHealthTestQuery;

function cameraTestPath(
  test: "latest-image" | "stream" | "health",
  parameter: keyof CameraTestQuery,
  url: string,
): string {
  return `/camera/test/${test}?${queryBuilder<Partial<CameraTestQuery>>({ [parameter]: url.trim() })}`;
}

export async function getLatestImageAsync(
  cameraId: number,
  captureNew: boolean = false,
) {
  try {
    const suffix = captureNew
      ? `?${queryBuilder<LatestImageQuery>({ captureNew })}`
      : "";
    const response = await apiFetch(
      `${SERVER_URL}/api/v2/camera/${cameraId}/latest-image${suffix}`,
      {
        method: "GET",
        headers: {},
        mode: "cors",
      },
    );
    if (response.ok) {
      const blob = await response.blob();
      return URL.createObjectURL(blob);
    }
    return (await response.json()) as ErrorResponse;
  } catch (e) {
    console.error(`Error fetching latest image: ${e}`);
    return;
  }
}

export async function testCameraLatestImageAsync(
  captureUrl: string,
): Promise<string> {
  const response = await apiFetch(
    `${SERVER_URL}/api/v2${cameraTestPath("latest-image", "captureUrl", captureUrl)}`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
    },
  );

  if (!response.ok) {
    const errorResponse = (await response.json()) as ErrorResponse;
    throw new Error(
      getErrorMessage(errorResponse, "Failed to fetch test camera image."),
    );
  }

  return URL.createObjectURL(await response.blob());
}

export function getCameraStreamTestUrl(streamUrl: string): string {
  return `${SERVER_URL}/api/v2${cameraTestPath("stream", "streamUrl", streamUrl)}`;
}

export async function testCameraHealthAsync(
  healthUrl: string,
): Promise<CameraHealthTestResult> {
  return requestAsync(
    "GET",
    cameraTestPath("health", "healthUrl", healthUrl),
    "Failed to check camera health.",
  );
}

const DOWNLOAD_FRAME_LIFETIME_MS = 10 * 60 * 1000;

/**
 * Starts a timelapse download in a hidden frame. A download never loads a document into the
 * frame, so a load event means the server answered with an error, which is passed to `onError`.
 */
export function downloadTimelapse(
  cameraId: number,
  kind: "archive" | "video",
  range: TimelapseDownloadQuery,
  onError: (message: string) => void,
) {
  const query = queryBuilder<TimelapseDownloadQuery>(range);
  const iframe = document.createElement("iframe");
  iframe.style.display = "none";
  iframe.src = `${SERVER_URL}/api/v2/camera/${cameraId}/timelapse/${kind}${query ? `?${query}` : ""}`;

  const removalTimer = setTimeout(
    () => iframe.remove(),
    DOWNLOAD_FRAME_LIFETIME_MS,
  );
  iframe.onload = () => {
    const fallback = `Failed to download the timelapse ${kind}.`;
    let message = fallback;
    try {
      const text = iframe.contentDocument?.body.textContent ?? "";
      message = getErrorMessage(JSON.parse(text) as ErrorResponse, fallback);
    } catch {
      // The gateway answers with an HTML page when the server is unreachable.
    }
    clearTimeout(removalTimer);
    iframe.remove();
    onError(message);
  };
  document.body.appendChild(iframe);
}

export async function getTimelapseDaysAsync(
  cameraId: number,
): Promise<TimelapseDay[]> {
  return requestAsync(
    "GET",
    `/camera/${cameraId}/timelapse/days`,
    "Failed to load the timelapse days.",
  );
}

export function getTimelapseDayVideoUrl(cameraId: number, day: string): string {
  return `${SERVER_URL}/api/v2/camera/${cameraId}/timelapse/days/${day}/video`;
}

export async function getLivestreamAsync(cameraId: number) {
  return `${SERVER_URL}/api/v2/camera/${cameraId}/stream`;
}

export async function getCameraSettingsListAsync(): Promise<CameraSettings[]> {
  return requestAsync("GET", "/camera", "Error fetching the cameras");
}

export const cameraSettingsQuery = queryOptions({
  queryKey: ["cameraSettingsList"],
  queryFn: () => getCameraSettingsListAsync(),
  refetchInterval: 60000,
});

export async function createCameraSettingsAsync(
  settings: CameraSettingsCreate,
): Promise<CameraSettings> {
  return requestAsync("POST", "/camera", "Error adding the camera", settings);
}

export async function updateCameraSettingsAsync(
  cameraId: number,
  settings: CameraSettingsUpdate,
): Promise<void> {
  await requestAsync(
    "PATCH",
    `/camera/${cameraId}/settings`,
    "Error updating the camera",
    settings,
  );
}

export async function deleteCameraSettingsAsync(
  cameraId: number,
): Promise<void> {
  await requestAsync(
    "DELETE",
    `/camera/${cameraId}`,
    "Error deleting the camera",
  );
}

export async function clearAllImagesAsync(cameraId: number): Promise<void> {
  await requestAsync(
    "DELETE",
    `/camera/${cameraId}/timelapse/images`,
    "Error clearing the images",
  );
}
