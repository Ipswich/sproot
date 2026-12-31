import { Navigate, useLoaderData } from "react-router-dom";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import type { CameraSettings, Output } from "@sproot/common/api/v2/Schemas";

export default function HomeRouter() {
  const { readingTypes, outputs, cameraSettings } = useLoaderData() as {
    readingTypes: Partial<Record<ReadingType, string>>;
    outputs: Output[];
    cameraSettings: CameraSettings[];
  };

  if (cameraSettings.some((camera) => camera.enabled)) {
    return <Navigate to="/live-view" replace />;
  }

  if (Object.keys(readingTypes || {}).length > 0) {
    const firstReadingType = Object.keys(readingTypes)[0];
    return <Navigate to={`/sensor-data/${firstReadingType}`} replace />;
  }

  if (outputs.length > 0) {
    return <Navigate to="/output-states" replace />;
  }

  return <Navigate to="/settings/sensors" replace />;
}
