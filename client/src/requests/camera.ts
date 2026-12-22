import { SDBCameraSettings } from "@sproot/database/SDBCameraSettings";
import { TimelapseDay } from "@sproot/common/camera/TimelapseDay";
import {
  SuccessResponse,
  ErrorResponse,
} from "@sproot/common/api/v2/Responses";
import {
  SERVER_URL,
  getErrorMessage,
  readDataAsync,
  requestAsync,
} from "./api";

export type CameraHealthTestResult = {
  ok: boolean;
  statusCode: number;
  statusText: string;
  contentType: string | null;
  bodyPreview: string;
};

function buildCameraTestUrl(
  path: "latest-image" | "stream" | "health",
  queryKey: "captureUrl" | "streamUrl" | "healthUrl",
  url: string,
): string {
  const params = new URLSearchParams({
    [queryKey]: url.trim(),
  });

  return `${SERVER_URL}/api/v2/camera/test/${path}?${params.toString()}`;
}

export type NewCameraSettings = Omit<SDBCameraSettings, "id">;

export async function getLatestImageAsync(
  cameraId: number,
  captureNew: boolean = false,
) {
  try {
    const params = new URLSearchParams();
    if (captureNew) {
      params.set("captureNew", "true");
    }

    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    const response = await fetch(
      `${SERVER_URL}/api/v2/camera/${cameraId}/latest-image${suffix}`,
      {
        method: "GET",
        headers: {},
        mode: "cors",
        // credentials: "include",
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
  const response = await fetch(
    buildCameraTestUrl("latest-image", "captureUrl", captureUrl),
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
  return buildCameraTestUrl("stream", "streamUrl", streamUrl);
}

export async function testCameraHealthAsync(
  healthUrl: string,
): Promise<CameraHealthTestResult> {
  const response = await fetch(
    buildCameraTestUrl("health", "healthUrl", healthUrl),
    {
      method: "GET",
      headers: {},
      mode: "cors",
    },
  );

  const json = (await response.json()) as SuccessResponse | ErrorResponse;
  if (!response.ok) {
    throw new Error(
      getErrorMessage(json as ErrorResponse, "Failed to check camera health."),
    );
  }

  return (json as SuccessResponse).content?.data as CameraHealthTestResult;
}

const DOWNLOAD_FRAME_LIFETIME_MS = 10 * 60 * 1000;

/**
 * Starts a timelapse download in a hidden frame. A download never loads a document into the
 * frame, so a load event means the server answered with an error, which is passed to `onError`.
 */
export function downloadTimelapse(
  cameraId: number,
  kind: "archive" | "video",
  range: { from?: string; to?: string },
  onError: (message: string) => void,
) {
  const query = new URLSearchParams(range).toString();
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

export async function getLivestreamAsync(cameraId: number) {
  return `${SERVER_URL}/api/v2/camera/${cameraId}/stream`;
}

export async function getCameraSettingsListAsync(): Promise<
  SDBCameraSettings[]
> {
  const response = await fetch(`${SERVER_URL}/api/v2/camera`, {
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

export async function createCameraSettingsAsync(
  settings: NewCameraSettings,
): Promise<SDBCameraSettings> {
  const response = await fetch(`${SERVER_URL}/api/v2/camera`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings),
    mode: "cors",
  });
  if (!response.ok) {
    console.error(`Error creating camera settings: ${response}`);
  }
  return readDataAsync(response);
}

export async function updateCameraSettingsAsync(
  cameraId: number,
  settings: NewCameraSettings,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/camera/${cameraId}/settings`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error updating camera settings: ${response}`);
  }
}

export async function deleteCameraSettingsAsync(
  cameraId: number,
): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/camera/${cameraId}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
  });
  if (!response.ok) {
    console.error(`Error deleting camera settings: ${response}`);
  }
}

export async function clearAllImagesAsync(cameraId: number): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/camera/${cameraId}/timelapse/images`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error clearing all images: ${response}`);
  }
}
