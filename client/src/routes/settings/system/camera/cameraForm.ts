import {
  CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_DEFAULT,
  CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_MAX,
  CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_MIN,
} from "@sproot/common/utility/Constants";
import type { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import type { NewCameraSettings } from "../../../../requests/camera";
import {
  EMPTY_TIME,
  isTimeOfDay,
  offsetSecondsOf,
  type TimeExpression,
  toTimeExpression,
} from "../../../common/timeExpression";

/** The number fields are empty while nothing is filled in. */
export interface CameraValues {
  name: string;
  enabled: boolean;
  captureUrl: string;
  streamUrl: string;
  healthUrl: string;
  refreshSeconds: number | "";
  timelapseEnabled: boolean;
  timelapseMinutes: number | "";
  /** Empty when the timelapse runs all day, as is the end. */
  timelapseStart: TimeExpression;
  timelapseEnd: TimeExpression;
  retentionDays: number | "";
  retentionMegabytes: number | "";
}

const NEW_CAMERA: Omit<CameraValues, "name"> = {
  enabled: false,
  captureUrl: "http://camera:3002/capture",
  streamUrl: "http://camera:3002/stream.mjpg",
  healthUrl: "",
  refreshSeconds: CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_DEFAULT,
  timelapseEnabled: false,
  timelapseMinutes: 5,
  timelapseStart: EMPTY_TIME,
  timelapseEnd: EMPTY_TIME,
  retentionDays: 90,
  retentionMegabytes: 5000,
};

export const newCameraValues = (name: string): CameraValues => ({
  name,
  ...NEW_CAMERA,
});

export function toCameraValues(camera: SDBCameraSettings): CameraValues {
  return {
    name: camera.name,
    enabled: camera.enabled,
    captureUrl: camera.captureUrl,
    streamUrl: camera.streamUrl,
    healthUrl: camera.healthUrl,
    refreshSeconds: camera.latestImageRefreshIntervalSeconds,
    timelapseEnabled: camera.timelapseEnabled,
    timelapseMinutes: camera.timelapseInterval ?? "",
    timelapseStart: toTimeExpression(
      camera.timelapseStartTime,
      camera.timelapseStartOffsetSeconds,
    ),
    timelapseEnd: toTimeExpression(
      camera.timelapseEndTime,
      camera.timelapseEndOffsetSeconds,
    ),
    retentionDays: camera.imageRetentionDays,
    retentionMegabytes: camera.imageRetentionSize,
  };
}

/** Builds the request for valid form values. */
export function toCameraRequest(values: CameraValues): NewCameraSettings {
  return {
    enabled: values.enabled,
    name: values.name.trim(),
    captureUrl: values.captureUrl.trim(),
    streamUrl: values.streamUrl.trim(),
    healthUrl: values.healthUrl.trim(),
    latestImageRefreshIntervalSeconds: Number(values.refreshSeconds),
    timelapseEnabled: values.timelapseEnabled,
    timelapseInterval: values.timelapseMinutes || null,
    timelapseStartTime: values.timelapseStart.value || null,
    timelapseStartOffsetSeconds: offsetSecondsOf(values.timelapseStart),
    timelapseEndTime: values.timelapseEnd.value || null,
    timelapseEndOffsetSeconds: offsetSecondsOf(values.timelapseEnd),
    imageRetentionDays: Number(values.retentionDays),
    imageRetentionSize: Number(values.retentionMegabytes),
  };
}

function urlError(label: string, url: string): string | null {
  if (!url.trim()) {
    return null;
  }
  try {
    return /^https?:$/.test(new URL(url.trim()).protocol)
      ? null
      : `${label} must use http or https.`;
  } catch {
    return `${label} must be a valid URL.`;
  }
}

const isBetween = (value: number | "", min: number, max: number) =>
  value !== "" && value >= min && value <= max;

/** Returns everything that has to be fixed before the camera can be saved. */
export function validateCamera(values: CameraValues): string[] {
  const { timelapseEnabled, timelapseStart, timelapseEnd } = values;
  const hasCaptureUrl = values.captureUrl.trim() !== "";
  const min = CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_MIN;
  const max = CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_MAX;
  const isValidWindowEnd = ({ value }: TimeExpression) =>
    value === "" || isTimeOfDay(value);

  return [
    isBetween(values.name.trim().length, 1, 64)
      ? null
      : "Name must be between 1 and 64 characters.",
    isBetween(values.refreshSeconds, min, max)
      ? null
      : `Image capture interval must be between ${min} and ${max} seconds.`,
    urlError("Capture URL", values.captureUrl),
    urlError("Stream URL", values.streamUrl),
    urlError("Health URL", values.healthUrl),
    hasCaptureUrl || values.streamUrl.trim()
      ? null
      : "Provide at least a capture URL or a stream URL.",
    isBetween(values.retentionDays, 0, Infinity)
      ? null
      : "Image retention days must be zero or greater.",
    isBetween(values.retentionMegabytes, 0, Infinity)
      ? null
      : "Image retention size must be zero or greater.",
    timelapseEnabled && !hasCaptureUrl
      ? "Capture URL is required when timelapse is enabled."
      : null,
    timelapseEnabled && !isBetween(values.timelapseMinutes, 1, 1440)
      ? "Timelapse interval must be between 1 and 1440 minutes when timelapse is enabled."
      : null,
    isValidWindowEnd(timelapseStart) && isValidWindowEnd(timelapseEnd)
      ? null
      : "Timelapse start and end time must use HH:MM or a supported solar/lunar point.",
    (timelapseStart.value === "") === (timelapseEnd.value === "")
      ? null
      : "Timelapse start and end time must both be set or both be empty.",
  ].filter((error) => error !== null);
}

export function describeSources(values: CameraValues): string {
  const sources = [
    values.captureUrl.trim() ? "Latest capture" : null,
    values.streamUrl.trim() ? "Live stream" : null,
    values.healthUrl.trim() ? "Health check" : null,
  ].filter((source) => source !== null);

  return sources.join(" • ") || "No camera source configured";
}
