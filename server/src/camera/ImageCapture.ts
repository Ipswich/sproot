import fs, { createWriteStream } from "fs";
import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import winston from "winston";
import Timelapse from "./Timelapse";
import TimelapseArchive, { TimelapseArchiveResult, TimelapseDateRange } from "./TimelapseArchive";
import { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import { TimeExpressionResolver } from "../automation/conditions/TimeExpressionResolver";
import TimelapseStorage from "./TimelapseStorage";
import TimelapseVideos, { TimelapseVideoResult } from "./TimelapseVideos";
import { TimelapseDay } from "@sproot/common/camera/TimelapseDay";
import { getCameraImageDirectory, getCameraLatestImagePath } from "./CameraPaths";
import { recordCameraImageCapture } from "../telemetry/Metrics";

type AddImageToTimelapseFunction = (filename: string, directory: string) => Promise<void>;

class ImageCapture {
  #cameraId: number;
  #timelapse: Timelapse;
  #archive: TimelapseArchive;
  #videos: TimelapseVideos;
  #storage: TimelapseStorage;
  #logger: winston.Logger;
  #isRemovingImages: boolean = false;
  #isDisposed: boolean = false;

  constructor(
    cameraIdOrLogger: number | winston.Logger,
    addImageToTimelapseFunction?: AddImageToTimelapseFunction,
    logger?: winston.Logger,
    timeExpressionResolver: TimeExpressionResolver = TimeExpressionResolver.createNoop(),
  ) {
    if (typeof cameraIdOrLogger === "number") {
      this.#cameraId = cameraIdOrLogger;
      this.#logger = logger!;
      this.#storage = new TimelapseStorage(this.#cameraId, this.#logger);
      this.#archive = new TimelapseArchive(this.#cameraId, this.#storage, this.#logger);
      this.#videos = new TimelapseVideos(this.#cameraId, this.#storage, this.#logger);
      this.#timelapse = new Timelapse(
        cameraIdOrLogger,
        async (filename: string, directory: string) => {
          await addImageToTimelapseFunction!(filename, directory);
          await this.#storage.countAddedImageAsync(path.join(directory, filename));
        },
        this.#logger,
        timeExpressionResolver,
      );
      return;
    }

    this.#cameraId = 1;
    this.#logger = cameraIdOrLogger;
    this.#storage = new TimelapseStorage(this.#cameraId, this.#logger);
    this.#archive = new TimelapseArchive(this.#cameraId, this.#storage, this.#logger);
    this.#videos = new TimelapseVideos(this.#cameraId, this.#storage, this.#logger);
    this.#timelapse = new Timelapse(
      async (filename: string, directory: string) => {
        const latestImage = await this.getLatestImageAsync();
        if (!latestImage) {
          return;
        }

        await fs.promises.mkdir(directory, { recursive: true });
        const outputPath = path.join(directory, filename);
        await fs.promises.writeFile(outputPath, latestImage as unknown as Uint8Array);
        await this.#storage.countAddedImageAsync(outputPath);
      },
      this.#logger,
      undefined,
      timeExpressionResolver,
    );
  }

  updateTimelapseSettings(settings: SDBCameraSettings): void {
    this.#timelapse.updateSettings(settings);
  }

  async captureImageAsync(
    fileName: string,
    url: string,
    headers: Record<string, string>,
    directory = getCameraImageDirectory(this.#cameraId),
  ): Promise<boolean> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "GET",
        headers,
      });
      if (!response.ok || !response.body) {
        this.#logger.error("Image capture was unsuccessful", {
          "sproot.camera.upstream.status_code": response.status,
          "sproot.camera.image.path": path.join(directory, fileName),
        });
        recordCameraImageCapture(this.#cameraId, "failure");
        return false;
      }

      // The camera can be deleted during the request, and this would create its directory again.
      if (this.#isDisposed) {
        await response.body.cancel();
        return false;
      }

      await fs.promises.mkdir(directory, { recursive: true });
      const outputPath = path.join(directory, fileName);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(outputPath));

      this.#logger.info(`Image captured. Filename: ${outputPath}`);
      recordCameraImageCapture(this.#cameraId, "success");
      return true;
    } catch (e) {
      this.#logger.error("Image capture failed", {
        "sproot.camera.image.path": path.join(directory, fileName),
        err: e,
      });
      recordCameraImageCapture(this.#cameraId, "failure");
      return false;
    }
  }

  async captureLatestImageAsync(url: string, headers: Record<string, string>): Promise<boolean> {
    return this.captureImageAsync(
      "latest.jpg",
      url,
      headers,
      getCameraImageDirectory(this.#cameraId),
    );
  }

  async getLatestImageAsync(): Promise<Buffer | null> {
    const imagePath = getCameraLatestImagePath(this.#cameraId);
    if (!fs.existsSync(imagePath)) {
      return null;
    }

    return fs.promises.readFile(imagePath);
  }

  /** Brings files from earlier versions up to date and counts the images already on disk. */
  async initializeAsync(): Promise<void> {
    await this.#archive.removeStoredArchiveAsync();
    await this.#storage.initializeAsync();
    await this.#videos.initializeAsync();
  }

  getTimelapseImageCount(): number {
    return this.#storage.imageCount;
  }

  getTimelapseImageBytes(): number {
    return this.#storage.imageBytes;
  }

  async openTimelapseArchiveAsync(range?: TimelapseDateRange): Promise<TimelapseArchiveResult> {
    if (this.#isRemovingImages) {
      return { status: "busy" };
    }
    return this.#archive.openAsync(range);
  }

  /** The day that timelapse images are being added to, or null when none are. */
  getOpenTimelapseDay(): string | null {
    return this.#timelapse.getOpenDay();
  }

  getTimelapseDaysAsync(): Promise<TimelapseDay[]> {
    return this.#videos.getDaysAsync(this.getOpenTimelapseDay());
  }

  getTimelapseDayVideoPathAsync(day: string): Promise<string | null> {
    return this.#videos.getReadyVideoPathAsync(day, this.getOpenTimelapseDay());
  }

  encodeTimelapseVideoAsync(day: string, signal?: AbortSignal): Promise<void> {
    return this.#videos.encodeDayAsync(day, signal);
  }

  async openTimelapseVideoAsync(range: TimelapseDateRange = {}): Promise<TimelapseVideoResult> {
    if (this.#isRemovingImages) {
      return { status: "busy" };
    }
    return this.#videos.openAsync(range, this.getOpenTimelapseDay());
  }

  async clearAllImagesAsync(): Promise<boolean> {
    if (this.#isReadingImages || this.#isRemovingImages) {
      return false;
    }

    this.#isRemovingImages = true;
    try {
      await this.#storage.clearAsync();
      await this.#videos.removeOrphansAsync();
    } finally {
      this.#isRemovingImages = false;
    }
    this.#logger.info("All timelapse images cleared", { "sproot.camera.id": this.#cameraId });
    return true;
  }

  async runImageRetentionAsync(
    retentionSize: number | null,
    retentionDays: number | null,
    now = new Date(),
  ): Promise<void> {
    if (this.#isRemovingImages || this.#isReadingImages) {
      return;
    }

    this.#isRemovingImages = true;
    try {
      await this.#storage.applyRetentionAsync(retentionSize ?? Infinity, retentionDays ?? 0, now);
      await this.#videos.removeOrphansAsync();
    } finally {
      this.#isRemovingImages = false;
    }
  }

  /** Whether a download still needs the stored images or videos. */
  get #isReadingImages(): boolean {
    return this.#archive.isStreaming || this.#videos.isJoining;
  }

  [Symbol.dispose](): void {
    this.#isDisposed = true;
    this.#timelapse[Symbol.dispose]();
  }
}

export default ImageCapture;
