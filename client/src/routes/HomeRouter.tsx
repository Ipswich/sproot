import { Navigate, useLoaderData } from "react-router-dom";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";

export default function HomeRouter() {
  const { readingTypes, outputs, cameraSettings } = useLoaderData() as {
    readingTypes: Partial<Record<ReadingType, string>>;
    outputs: Record<string, IOutputBase>;
    cameraSettings: SDBCameraSettings[];
  };

  if (cameraSettings.some((camera) => camera.enabled)) {
    return <Navigate to="/live-view" replace />;
  }

  if (Object.keys(readingTypes || {}).length > 0) {
    const firstReadingType = Object.keys(readingTypes)[0];
    return <Navigate to={`/sensor-data/${firstReadingType}`} replace />;
  }

  if (Object.keys(outputs || {}).length > 0) {
    return <Navigate to="/output-states" replace />;
  }

  return <Navigate to="/settings/sensors" replace />;
}
