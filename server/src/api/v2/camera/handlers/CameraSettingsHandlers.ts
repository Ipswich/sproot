import { Request, Response } from "express";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { CameraManager } from "../../../../camera/CameraManager";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import {
  CameraSettings,
  CameraSettingsCreate,
  CameraSettingsUpdate,
} from "@sproot/common/api/v2/Schemas";
import { CameraConfiguration } from "../../../../camera/CameraConfiguration";
import { isDynamicTimePoint } from "@sproot/common/automation/TimeConditionTimePoints";
import { SettingsService } from "../../../../settings/SettingsService";
import { SETTINGS } from "../../../../database/settings/SettingsSchema";
import { isHttpUrl } from "../isHttpUrl";
import { toCameraSettingsResponse } from "../toCameraSettingsResponse";

const OPTIONAL_SETTINGS = {
  captureUrl: "",
  streamUrl: "",
  healthUrl: "",
  timelapseInterval: null,
  timelapseStartTime: null,
  timelapseStartOffsetSeconds: null,
  timelapseEndTime: null,
  timelapseEndOffsetSeconds: null,
} satisfies Partial<CameraConfiguration>;

function isConfigured(url: string | undefined): url is string {
  return url !== undefined && url.trim() !== "";
}

async function findMissingLocationAsync(
  settingsService: SettingsService,
  { timelapseStartTime, timelapseEndTime }: CameraSettingsUpdate,
): Promise<string[]> {
  if (![timelapseStartTime, timelapseEndTime].some((time) => time && isDynamicTimePoint(time))) {
    return [];
  }

  const settings = await settingsService.getManyAsync([
    SETTINGS.system.latitude,
    SETTINGS.system.longitude,
  ]);

  const problems: string[] = [];
  if (typeof settings[SETTINGS.system.latitude] !== "string") {
    problems.push("Dynamic solar/lunar time points require system.latitude to be configured.");
  }
  if (typeof settings[SETTINGS.system.longitude] !== "string") {
    problems.push("Dynamic solar/lunar time points require system.longitude to be configured.");
  }
  return problems;
}

function findUrlProblems(settings: CameraSettingsUpdate): string[] {
  const problems = (["captureUrl", "streamUrl", "healthUrl"] as const)
    .filter((key) => isConfigured(settings[key]) && !isHttpUrl(settings[key]))
    .map((key) => `${key} must be a valid http or https URL`);
  if (!isConfigured(settings.captureUrl) && !isConfigured(settings.streamUrl)) {
    problems.push("At least one of captureUrl or streamUrl must be configured");
  }
  return problems;
}

function findTimelapseProblems(settings: CameraSettingsUpdate): string[] {
  const problems: string[] = [];
  if (settings.timelapseEnabled && settings.timelapseInterval == null) {
    problems.push("timelapseInterval is required when timelapseEnabled is true");
  }
  if (settings.timelapseEnabled && !isConfigured(settings.captureUrl)) {
    problems.push("captureUrl is required when timelapseEnabled is true");
  }
  if ((settings.timelapseStartTime == null) !== (settings.timelapseEndTime == null)) {
    problems.push(
      "Both timelapseStartTime and timelapseEndTime must be provided or both must be null",
    );
  }
  for (const point of ["timelapseStart", "timelapseEnd"] as const) {
    const time = settings[`${point}Time`];
    if (settings[`${point}OffsetSeconds`] == null) {
      continue;
    }
    if (time == null) {
      problems.push(`${point}OffsetSeconds requires ${point}Time to be set`);
    } else if (!isDynamicTimePoint(time)) {
      problems.push(`${point}OffsetSeconds is only supported for solar/lunar time points`);
    }
  }
  return problems;
}

/**
 * `settings` is the camera as it would be saved, and `sentSettings` the part of it in the request. Only
 * times in the request need a location, so that a camera can still be changed after the location is cleared.
 */
async function findProblemsAsync(
  settingsService: SettingsService,
  settings: CameraSettingsUpdate,
  sentSettings: CameraSettingsUpdate,
): Promise<string[]> {
  return [
    ...findUrlProblems(settings),
    ...findTimelapseProblems(settings),
    ...(await findMissingLocationAsync(settingsService, sentSettings)),
  ];
}

export async function listCameraSettingsAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<CameraSettings[]>> {
  const cameraManager = request.app.get(DI_KEYS.CameraManager) as CameraManager;
  const settings = await cameraManager.listCameraSettingsAsync();
  return {
    statusCode: 200,
    content: {
      data: settings.map(toCameraSettingsResponse),
    },
    ...response.locals["defaultProperties"],
  };
}

export async function getCameraSettingsAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<CameraSettings> | ErrorResponse> {
  const cameraId = Number(request.params["cameraId"]);

  const cameraManager = request.app.get(DI_KEYS.CameraManager) as CameraManager;
  const settings = await cameraManager.getCameraSettingsAsync(cameraId);
  if (!settings) {
    return {
      statusCode: 404,
      error: {
        name: "Not Found",
        url: request.originalUrl,
        details: [`Camera ${cameraId} was not found`],
      },
      ...response.locals["defaultProperties"],
    };
  }

  return {
    statusCode: 200,
    content: {
      data: toCameraSettingsResponse(settings),
    },
    ...response.locals["defaultProperties"],
  };
}

export async function createCameraSettingsAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<CameraSettings> | ErrorResponse> {
  const newSettings: CameraSettingsCreate = request.body;
  const settingsService = request.app.get(DI_KEYS.SettingsService) as SettingsService;
  const problems = await findProblemsAsync(settingsService, newSettings, newSettings);
  if (problems.length > 0) {
    return {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: problems,
      },
      ...response.locals["defaultProperties"],
    };
  }

  try {
    const cameraManager = request.app.get(DI_KEYS.CameraManager) as CameraManager;
    const createdSettings = await cameraManager.addCameraSettingsAsync({
      ...OPTIONAL_SETTINGS,
      ...newSettings,
    });
    return {
      statusCode: 201,
      content: {
        data: toCameraSettingsResponse(createdSettings),
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [`Failed to create camera settings: ${(error as Error).message}`],
      },
      ...response.locals["defaultProperties"],
    };
  }
}

export async function updateCameraSettingsAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<CameraSettings> | ErrorResponse> {
  const cameraId = Number(request.params["cameraId"]);

  const newSettings: CameraSettingsUpdate = request.body;
  const settingsService = request.app.get(DI_KEYS.SettingsService) as SettingsService;
  const cameraManager = request.app.get(DI_KEYS.CameraManager) as CameraManager;
  const notFound = (): ErrorResponse => ({
    statusCode: 404,
    error: {
      name: "Not Found",
      url: request.originalUrl,
      details: [`Camera ${cameraId} was not found`],
    },
    ...response.locals["defaultProperties"],
  });

  try {
    const savedSettings = await cameraManager.getCameraSettingsAsync(cameraId);
    if (!savedSettings) {
      return notFound();
    }
    const problems = await findProblemsAsync(
      settingsService,
      { ...savedSettings, ...newSettings },
      newSettings,
    );
    if (problems.length > 0) {
      return {
        statusCode: 400,
        error: {
          name: "Bad Request",
          url: request.originalUrl,
          details: problems,
        },
        ...response.locals["defaultProperties"],
      };
    }

    const updatedSettings = await cameraManager.updateCameraSettingsAsync({
      ...newSettings,
      id: cameraId,
    });
    if (!updatedSettings) {
      return notFound();
    }

    return {
      statusCode: 200,
      content: {
        data: toCameraSettingsResponse(updatedSettings),
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [`Failed to update camera settings: ${(error as Error).message}`],
      },
      ...response.locals["defaultProperties"],
    };
  }
}

export async function deleteCameraSettingsAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  const cameraId = Number(request.params["cameraId"]);

  const cameraManager = request.app.get(DI_KEYS.CameraManager) as CameraManager;
  const deleted = await cameraManager.deleteCameraSettingsAsync(cameraId);
  if (!deleted) {
    return {
      statusCode: 404,
      error: {
        name: "Not Found",
        url: request.originalUrl,
        details: [`Camera ${cameraId} was not found`],
      },
      ...response.locals["defaultProperties"],
    };
  }

  return {
    statusCode: 200,
    content: {
      data: `Camera ${cameraId} deleted successfully`,
    },
    ...response.locals["defaultProperties"],
  };
}
