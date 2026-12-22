import { SDBCameraSettings } from "@sproot/database/SDBCameraSettings";
import {
  CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_DEFAULT,
  CRON,
} from "@sproot/common/utility/Constants";
import { ICameraRepository } from "../database/repositories/camera/ICameraRepository";
import { CronJob } from "cron";
import { detachFromTrace } from "../telemetry/Spans";
import winston from "winston";
import ImageCapture from "./ImageCapture";
import { createCameraRequestHeaders } from "./CameraRequestHeaders";
import { IEventBus } from "../eventbus/IEventBus";
import { CameraSettingsModifiedEvent } from "../eventbus/events/camera/CameraSettingsModifiedEvent";
import { Events } from "../eventbus/events/Events";
import { TimelapseArchiveResult, TimelapseDateRange } from "./TimelapseArchive";
import { TimelapseVideoResult } from "./TimelapseVideos";
import { isFfmpegInstalledAsync } from "./Ffmpeg";
import CameraFileCleanup from "./CameraFileCleanup";
import { TimelapseDay } from "@sproot/common/camera/TimelapseDay";
import { TimeExpressionResolver } from "../automation/conditions/TimeExpressionResolver";

/** Second 45 of every minute, away from the hourly maintenance at second 0. */
const CLOSED_WINDOW_SCHEDULE = "45 * * * * *";

type ManagedCamera = {
  settings: SDBCameraSettings;
  imageCapture: ImageCapture;
  lastLatestImageRefreshAt: number | null;
  openTimelapseDay: string | null;
};

type PendingVideo = { cameraId: number; day: string; imageCapture: ImageCapture };

class CameraManager {
  #eventBus: IEventBus;
  #cameraRepository: ICameraRepository;
  #logger: winston.Logger;
  #timeExpressionResolver: TimeExpressionResolver;
  #managedCameras = new Map<number, ManagedCamera>();
  #lastUpdate: Promise<void> = Promise.resolve();
  #waitingUpdate: Promise<void> | null = null;
  #latestImageCronJob: CronJob;
  #fileCleanup: CameraFileCleanup;
  #closedWindowCronJob: CronJob;
  #videoEncoding: Promise<void> | null = null;
  #videoEncodingAbort = new AbortController();
  #hasWarnedAboutFfmpeg: boolean = false;
  #isRefreshingLatestImages: boolean = false;
  #isRunningCameraMaintenance: boolean = false;
  #disposed: boolean = false;
  #listenerCleanupFunction: () => void;

  static createInstanceAsync(
    eventBus: IEventBus,
    cameraRepository: ICameraRepository,
    timeExpressionResolver: TimeExpressionResolver = TimeExpressionResolver.createNoop(),
    logger: winston.Logger,
  ): Promise<CameraManager> {
    const cameraManager = new CameraManager(
      eventBus,
      cameraRepository,
      timeExpressionResolver,
      logger,
    );
    return cameraManager.regenerateAsync();
  }

  private constructor(
    eventBus: IEventBus,
    cameraRepository: ICameraRepository,
    timeExpressionResolver: TimeExpressionResolver,
    logger: winston.Logger,
  ) {
    this.#eventBus = eventBus;
    this.#cameraRepository = cameraRepository;
    this.#logger = logger;
    this.#timeExpressionResolver = timeExpressionResolver;
    this.#fileCleanup = new CameraFileCleanup(logger);
    this.#latestImageCronJob = new CronJob(
      CRON.EVERY_SECOND,
      async () => {
        await this.refreshLatestImagesAsync();
      },
      undefined,
      true,
      undefined,
      null,
      true,
      undefined,
      undefined,
      undefined,
      (err: unknown) => this.#logger.error("Latest image cron error", { err }),
    );

    this.#closedWindowCronJob = new CronJob(
      CLOSED_WINDOW_SCHEDULE,
      async () => {
        await this.runMaintenanceAfterClosedWindowsAsync();
      },
      undefined,
      true,
      undefined,
      null,
      true,
      undefined,
      undefined,
      undefined,
      (err: unknown) => this.#logger.error("Timelapse window cron error", { err }),
    );

    const cameraSettingsModifiedListener = async (_event: CameraSettingsModifiedEvent) => {
      await this.regenerateAsync();
    };

    const cameraSettingsModifiedUnsubscribe = this.#eventBus.subscribe(
      Events.CAMERA_SETTINGS_MODIFIED_EVENT,
      cameraSettingsModifiedListener,
    );

    this.#listenerCleanupFunction = () => {
      cameraSettingsModifiedUnsubscribe();
    };
  }

  get cameraSettings() {
    return Array.from(this.#managedCameras.values()).map((camera) => camera.settings);
  }

  async listCameraSettingsAsync() {
    return this.cameraSettings;
  }

  async getCameraSettingsAsync(cameraId: number) {
    return (
      this.#managedCameras.get(cameraId)?.settings ?? this.#cameraRepository.getByIdAsync(cameraId)
    );
  }

  getLatestImageAsync(cameraId: number) {
    return (
      this.#managedCameras.get(cameraId)?.imageCapture.getLatestImageAsync() ??
      Promise.resolve(null)
    );
  }

  async captureLatestImageAsync(cameraId: number): Promise<Buffer | null> {
    const camera = this.#managedCameras.get(cameraId);
    if (!camera || camera.settings.captureUrl.trim() === "") {
      return null;
    }

    const captured = await camera.imageCapture.captureLatestImageAsync(
      camera.settings.captureUrl,
      createCameraRequestHeaders(),
    );
    if (!captured) {
      return null;
    }

    return camera.imageCapture.getLatestImageAsync();
  }

  /** Applies image retention first, so the archive has no images past the camera's limits. */
  async openTimelapseArchiveAsync(
    cameraId: number,
    range?: TimelapseDateRange,
  ): Promise<TimelapseArchiveResult> {
    const imageCapture = await this.#getWithRetentionAppliedAsync(cameraId);
    return imageCapture?.openTimelapseArchiveAsync(range) ?? { status: "empty" };
  }

  /** Applies image retention first, so the video has no days past the camera's limits. */
  async openTimelapseVideoAsync(
    cameraId: number,
    range?: TimelapseDateRange,
  ): Promise<TimelapseVideoResult> {
    const imageCapture = await this.#getWithRetentionAppliedAsync(cameraId);
    return imageCapture?.openTimelapseVideoAsync(range) ?? { status: "empty" };
  }

  /** The camera's days with timelapse images, or null when there is no such camera. */
  async getTimelapseDaysAsync(cameraId: number): Promise<TimelapseDay[] | null> {
    return (await this.#managedCameras.get(cameraId)?.imageCapture.getTimelapseDaysAsync()) ?? null;
  }

  /** The file of a day's finished video, or null when the camera has none for that day. */
  async getTimelapseDayVideoPathAsync(cameraId: number, day: string): Promise<string | null> {
    return (
      (await this.#managedCameras.get(cameraId)?.imageCapture.getTimelapseDayVideoPathAsync(day)) ??
      null
    );
  }

  getTimelapseImageCount(): number {
    return Array.from(this.#managedCameras.values()).reduce(
      (total, camera) => total + camera.imageCapture.getTimelapseImageCount(),
      0,
    );
  }

  getTimelapseImageBytes(): number {
    return Array.from(this.#managedCameras.values()).reduce(
      (total, camera) => total + camera.imageCapture.getTimelapseImageBytes(),
      0,
    );
  }

  async clearAllImagesAsync(cameraId: number): Promise<boolean> {
    return this.#managedCameras.get(cameraId)?.imageCapture.clearAllImagesAsync() ?? false;
  }

  async fetchStreamAsync(cameraId: number): Promise<Response | null> {
    const camera = this.#managedCameras.get(cameraId);
    if (!camera?.settings.enabled || camera.settings.streamUrl.trim() === "") {
      return null;
    }

    return fetch(camera.settings.streamUrl, {
      method: "GET",
      headers: createCameraRequestHeaders(),
    });
  }

  async fetchHealthAsync(cameraId: number): Promise<Response | null> {
    const camera = this.#managedCameras.get(cameraId);
    if (!camera || camera.settings.healthUrl.trim() === "") {
      return null;
    }

    return fetch(camera.settings.healthUrl, {
      method: "GET",
      headers: createCameraRequestHeaders(),
    });
  }

  async addCameraSettingsAsync(
    cameraSettings: Omit<SDBCameraSettings, "id">,
  ): Promise<SDBCameraSettings> {
    const id = await this.#cameraRepository.addAsync(cameraSettings);
    try {
      await this.#fileCleanup.setAsideAsync(id);
    } catch (err) {
      this.#logger.error("Failed to move files left by an earlier camera", {
        "sproot.camera.id": id,
        err,
      });
    }
    await this.#eventBus.publishAsync(new CameraSettingsModifiedEvent({}));
    return {
      ...cameraSettings,
      id,
    };
  }

  async updateCameraSettingsAsync(
    newSettings: SDBCameraSettings,
  ): Promise<SDBCameraSettings | null> {
    const existingSettings = await this.#cameraRepository.getByIdAsync(newSettings.id);
    if (!existingSettings) {
      return null;
    }

    await this.#cameraRepository.updateAsync(newSettings);
    await this.#eventBus.publishAsync(new CameraSettingsModifiedEvent({}));
    return newSettings;
  }

  async deleteCameraSettingsAsync(cameraId: number): Promise<boolean> {
    const existingSettings = await this.#cameraRepository.getByIdAsync(cameraId);
    if (!existingSettings) {
      return false;
    }

    await this.#cameraRepository.deleteAsync(cameraId);
    await this.#eventBus.publishAsync(new CameraSettingsModifiedEvent({}));
    try {
      await this.#fileCleanup.discardAsync(cameraId);
    } catch (err) {
      this.#logger.error("Failed to remove a deleted camera's files", {
        "sproot.camera.id": cameraId,
        err,
      });
    }
    return true;
  }

  /** Applies image retention, starts encoding videos, and removes files without a camera. */
  async runScheduledMaintenanceAsync(): Promise<void> {
    await this.runCameraMaintenanceAsync();
    const cameras = await this.#cameraRepository.getAllAsync();
    await this.#fileCleanup.runAsync(cameras.map(({ id }) => id));
  }

  /** Resolves once every settings change made before the call is applied. */
  async regenerateAsync(): Promise<this> {
    await this.#updateCamerasAsync();
    if (!this.#disposed) {
      await this.refreshLatestImagesAsync(true);
      await this.runCameraMaintenanceAsync();
    }
    return this;
  }

  /** Runs one update at a time. Calls made during an update share the one that follows it. */
  #updateCamerasAsync(): Promise<void> {
    if (!this.#waitingUpdate) {
      this.#waitingUpdate = this.#lastUpdate.then(() => {
        this.#waitingUpdate = null;
        return this.#loadCamerasAsync();
      });
      this.#lastUpdate = this.#waitingUpdate.catch(() => {});
    }
    return this.#waitingUpdate;
  }

  async #loadCamerasAsync(): Promise<void> {
    if (this.#disposed) {
      return;
    }
    const settings = await this.#cameraRepository.getAllAsync();
    const previousCameras = this.#managedCameras;
    const nextCameras = new Map<number, ManagedCamera>();

    for (const cameraSettings of settings) {
      const existingCamera = previousCameras.get(cameraSettings.id);
      const imageCapture =
        existingCamera?.imageCapture ??
        new ImageCapture(
          cameraSettings.id,
          async (fileName: string, directory: string) => {
            const latestSettings = this.#managedCameras.get(cameraSettings.id)?.settings;
            const latestImageCapture = this.#managedCameras.get(cameraSettings.id)?.imageCapture;
            if (
              !latestSettings?.enabled ||
              !latestImageCapture ||
              latestSettings.captureUrl.trim() === ""
            ) {
              return;
            }

            await latestImageCapture.captureImageAsync(
              fileName,
              latestSettings.captureUrl,
              createCameraRequestHeaders(),
              directory,
            );
          },
          this.#logger,
          this.#timeExpressionResolver,
        );

      if (!existingCamera) {
        await imageCapture.initializeAsync();
      }
      detachFromTrace(() => imageCapture.updateTimelapseSettings(cameraSettings));
      nextCameras.set(cameraSettings.id, {
        settings: cameraSettings,
        imageCapture,
        lastLatestImageRefreshAt: existingCamera?.lastLatestImageRefreshAt ?? null,
        openTimelapseDay: imageCapture.getOpenTimelapseDay(),
      });
    }

    for (const [cameraId, managedCamera] of previousCameras.entries()) {
      if (!nextCameras.has(cameraId)) {
        managedCamera.imageCapture[Symbol.dispose]();
      }
    }

    this.#managedCameras = nextCameras;
  }

  async [Symbol.asyncDispose](): Promise<void> {
    this.#disposed = true;
    this.#listenerCleanupFunction();
    await this.#latestImageCronJob.stop();
    await this.#closedWindowCronJob.stop();
    this.#videoEncodingAbort.abort();
    await this.#videoEncoding;

    for (const managedCamera of this.#managedCameras.values()) {
      managedCamera.imageCapture[Symbol.dispose]();
    }
    this.#managedCameras.clear();
  }

  private async refreshLatestImagesAsync(force: boolean = false): Promise<void> {
    if (this.#isRefreshingLatestImages) {
      this.#logger.warn("Latest image refresh skipped: previous job still running.");
      return;
    }

    this.#isRefreshingLatestImages = true;
    try {
      const now = Date.now();
      const eligibleCameras = Array.from(this.#managedCameras.values()).filter(({ settings }) => {
        if (!settings.enabled || settings.captureUrl.trim() === "") {
          return false;
        }

        return force || this.shouldRefreshLatestImage(settings, now);
      });

      await Promise.all(
        eligibleCameras.map(async (managedCamera) => {
          await managedCamera.imageCapture.captureLatestImageAsync(
            managedCamera.settings.captureUrl,
            createCameraRequestHeaders(),
          );
          managedCamera.lastLatestImageRefreshAt = now;
        }),
      );
    } finally {
      this.#isRefreshingLatestImages = false;
    }
  }

  private shouldRefreshLatestImage(settings: SDBCameraSettings, now: number): boolean {
    const lastRefresh = this.#managedCameras.get(settings.id)?.lastLatestImageRefreshAt;
    if (lastRefresh == null) {
      return true;
    }

    const intervalSeconds =
      settings.latestImageRefreshIntervalSeconds ??
      CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_DEFAULT;
    return now - lastRefresh >= intervalSeconds * 1000;
  }

  private async runCameraMaintenanceAsync(): Promise<void> {
    if (this.#isRunningCameraMaintenance) {
      this.#logger.warn("Camera maintenance skipped: previous job still running.");
      return;
    }

    this.#isRunningCameraMaintenance = true;
    try {
      const enabledCameras = Array.from(this.#managedCameras.values()).filter(
        ({ settings }) => settings.enabled,
      );

      await Promise.all(
        enabledCameras.map(async ({ settings, imageCapture }) => {
          await imageCapture.runImageRetentionAsync(
            settings.imageRetentionSize,
            settings.imageRetentionDays,
          );
        }),
      );
    } finally {
      this.#isRunningCameraMaintenance = false;
    }

    this.#startEncodingVideos();
  }

  /** Runs maintenance as soon as a camera's day is complete, instead of at the next hour. */
  private async runMaintenanceAfterClosedWindowsAsync(): Promise<void> {
    let hasClosedWindow = false;
    for (const camera of this.#managedCameras.values()) {
      const openDay = camera.imageCapture.getOpenTimelapseDay();
      if (camera.openTimelapseDay !== null && camera.openTimelapseDay !== openDay) {
        hasClosedWindow = true;
      }
      camera.openTimelapseDay = openDay;
    }

    if (hasClosedWindow) {
      await this.runCameraMaintenanceAsync();
    }
  }

  async #getWithRetentionAppliedAsync(cameraId: number): Promise<ImageCapture | null> {
    const camera = this.#managedCameras.get(cameraId);
    if (!camera) {
      return null;
    }

    const { settings, imageCapture } = camera;
    if (settings.enabled) {
      await imageCapture.runImageRetentionAsync(
        settings.imageRetentionSize,
        settings.imageRetentionDays,
      );
    }
    return imageCapture;
  }

  /** Encodes in the background. A run in progress also picks up days that finish meanwhile. */
  #startEncodingVideos(): void {
    if (this.#videoEncoding || this.#disposed) {
      return;
    }
    this.#videoEncoding = detachFromTrace(() => this.#encodePendingVideosAsync())
      .catch((err: unknown) => {
        this.#logger.error("Timelapse video encoding error", { err });
      })
      .finally(() => {
        this.#videoEncoding = null;
      });
  }

  /** Encodes one video at a time across all cameras, trying each day at most once per run. */
  async #encodePendingVideosAsync(): Promise<void> {
    const { signal } = this.#videoEncodingAbort;
    const attempted = new Set<string>();
    let next = await this.#getNextPendingVideoAsync(attempted);
    if (next && !(await isFfmpegInstalledAsync())) {
      if (!this.#hasWarnedAboutFfmpeg) {
        this.#logger.warn("Timelapse videos are not generated because ffmpeg is not installed");
        this.#hasWarnedAboutFfmpeg = true;
      }
      return;
    }

    while (next && !signal.aborted) {
      const { cameraId, day, imageCapture } = next;
      attempted.add(getVideoKey(cameraId, day));
      try {
        await imageCapture.encodeTimelapseVideoAsync(day, signal);
      } catch (err) {
        if (!signal.aborted) {
          this.#logger.error(`Failed to encode timelapse video for ${day}`, {
            "sproot.camera.id": cameraId,
            err,
          });
        }
      }
      next = await this.#getNextPendingVideoAsync(attempted);
    }
  }

  /** The most recent day without a video, so a new day does not wait for a backlog of old ones. */
  async #getNextPendingVideoAsync(attempted: Set<string>): Promise<PendingVideo | null> {
    let latest: PendingVideo | null = null;
    for (const [cameraId, { imageCapture }] of this.#managedCameras) {
      for (const { day, video } of await imageCapture.getTimelapseDaysAsync()) {
        const isCandidate = video === "pending" && !attempted.has(getVideoKey(cameraId, day));
        if (isCandidate && (latest === null || day > latest.day)) {
          latest = { cameraId, day, imageCapture };
        }
      }
    }
    return latest;
  }
}

function getVideoKey(cameraId: number, day: string): string {
  return `${cameraId}/${day}`;
}

export { CameraManager };
