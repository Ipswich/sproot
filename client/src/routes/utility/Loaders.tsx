import { ReadingType } from "@sproot/sensors/ReadingType";
import { getCameraSettingsListAsync } from "../../requests/camera";
import { getOutputsAsync } from "../../requests/outputs";
import { getReadingTypesAsync } from "../../requests/sensors";
import { Params } from "react-router-dom";
import { IOutputBase } from "@sproot/outputs/IOutputBase";
import { SDBCameraSettings } from "@sproot/database/SDBCameraSettings";

type RootLoaderData = {
  readingTypes: Partial<Record<ReadingType, string>>;
  outputs: Record<string, IOutputBase>;
  cameraSettings: SDBCameraSettings[];
};

const CACHE_TTL_MS = 30000;

let cached: { data: Promise<RootLoaderData>; loadedAt: number } | null = null;

/** Makes the next `rootLoader` call load again, after something it returns has changed. */
export function clearRootData(): void {
  cached = null;
}

/** The data that the navigation and several pages are built from. */
export function rootLoader(): Promise<RootLoaderData> {
  if (cached && Date.now() - cached.loadedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  const data = Promise.all([
    getReadingTypesAsync(),
    getOutputsAsync(),
    getCameraSettingsListAsync(),
  ]).then(([readingTypes, outputs, cameraSettings]) => ({
    readingTypes,
    outputs,
    cameraSettings,
  }));
  cached = { data, loadedAt: Date.now() };
  data.catch(() => {
    if (cached?.data === data) {
      clearRootData();
    }
  });
  return data;
}

export async function sensorChartDataLoader({
  params,
}: {
  params: Params<"readingType">;
}) {
  return params.readingType;
}
