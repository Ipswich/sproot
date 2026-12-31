import { CameraSettings } from "@sproot/common/api/v2/Schemas";
import { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";

export function toCameraSettingsResponse(camera: SDBCameraSettings): CameraSettings {
  return {
    id: camera.id,
    enabled: camera.enabled,
    name: camera.name,
    captureUrl: camera.captureUrl,
    streamUrl: camera.streamUrl,
    healthUrl: camera.healthUrl,
    latestImageRefreshIntervalSeconds: camera.latestImageRefreshIntervalSeconds,
    timelapseEnabled: camera.timelapseEnabled,
    imageRetentionDays: camera.imageRetentionDays,
    imageRetentionSize: camera.imageRetentionSize,
    timelapseInterval: camera.timelapseInterval,
    timelapseStartTime: camera.timelapseStartTime,
    timelapseStartOffsetSeconds: camera.timelapseStartOffsetSeconds ?? null,
    timelapseEndTime: camera.timelapseEndTime,
    timelapseEndOffsetSeconds: camera.timelapseEndOffsetSeconds ?? null,
  };
}
