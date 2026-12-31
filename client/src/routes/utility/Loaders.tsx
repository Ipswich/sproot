import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { getCameraSettingsListAsync } from "../../requests/camera";
import { getOutputsAsync } from "../../requests/outputs";
import { getReadingTypesAsync } from "../../requests/sensors";
import { Params, redirect } from "react-router-dom";
import { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import type { IAuthenticationSession } from "@sproot/common/authentication/IUser";
import { getSessionAsync } from "../../requests/authentication";
import { loginUrl, readReturnTo } from "../../session/loginRedirect";

export type RootLoaderData = {
  session: IAuthenticationSession;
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

/**
 * The data that the navigation and several pages are built from. Redirects to the login page when
 * nobody is logged in.
 */
export function rootLoader(): Promise<RootLoaderData> {
  if (cached && Date.now() - cached.loadedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  const data = loadRootDataAsync();
  cached = { data, loadedAt: Date.now() };
  data.catch(() => {
    if (cached?.data === data) {
      clearRootData();
    }
  });
  return data;
}

async function loadRootDataAsync(): Promise<RootLoaderData> {
  const session = await getSessionAsync();
  if (session.authenticationEnabled && !session.user) {
    const { pathname, search } = window.location;
    throw redirect(loginUrl(pathname + search));
  }
  const [readingTypes, outputs, cameraSettings] = await Promise.all([
    getReadingTypesAsync(),
    getOutputsAsync(),
    getCameraSettingsListAsync(),
  ]);
  return { session, readingTypes, outputs, cameraSettings };
}

/** Leaves the login page when there is nothing to log in to, or someone is logged in already. */
export async function loginLoader(): Promise<IAuthenticationSession> {
  const session = await getSessionAsync();
  if (!session.authenticationEnabled || session.user) {
    throw redirect(readReturnTo(window.location.search));
  }
  return session;
}

export async function sensorChartDataLoader({
  params,
}: {
  params: Params<"readingType">;
}) {
  return params.readingType;
}
