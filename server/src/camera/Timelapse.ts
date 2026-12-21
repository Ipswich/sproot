import fs from "fs";
import winston from "winston";
import { createDateStamp, createTimeStampSuffix } from "@sproot/common/utility/Files";
import { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import {
  evaluateTimeWindow,
  resolveTimeWindowStart,
} from "../automation/conditions/ConditionUtils";
import { TimeExpressionResolver } from "../automation/conditions/TimeExpressionResolver";
import { CAMERA_TIMELAPSE_CAPTURE_SPAN, withRootSpanAsync } from "../telemetry/Spans";
import { getCameraTimelapseDayDirectory } from "./CameraPaths";

type AddImageToTimelapseFunction = (file: string, directory: string) => Promise<void>;

class Timelapse implements Disposable {
  #cameraId: number;
  #logger: winston.Logger;
  #intervalMinutes: number | null = null;
  #timer: NodeJS.Timeout | null = null;
  #addImageToTimelapseFunction: AddImageToTimelapseFunction;
  #cameraName: string | null = null;
  #enabled: boolean = false;
  #startTime: string | null = null;
  #startOffsetSeconds: number | null = null;
  #endTime: string | null = null;
  #endOffsetSeconds: number | null = null;
  #timeExpressionResolver: TimeExpressionResolver;

  constructor(
    cameraIdOrAddImageToTimelapseFunction: number | AddImageToTimelapseFunction,
    addImageToTimelapseFunctionOrLogger: AddImageToTimelapseFunction | winston.Logger,
    logger?: winston.Logger,
    timeExpressionResolver: TimeExpressionResolver = TimeExpressionResolver.createNoop(),
  ) {
    if (typeof cameraIdOrAddImageToTimelapseFunction === "number") {
      this.#cameraId = cameraIdOrAddImageToTimelapseFunction;
      this.#addImageToTimelapseFunction =
        addImageToTimelapseFunctionOrLogger as AddImageToTimelapseFunction;
      this.#logger = logger!;
      this.#timeExpressionResolver = timeExpressionResolver;
      return;
    }

    this.#cameraId = 1;
    this.#addImageToTimelapseFunction = cameraIdOrAddImageToTimelapseFunction;
    this.#logger = addImageToTimelapseFunctionOrLogger as winston.Logger;
    this.#timeExpressionResolver = timeExpressionResolver;
  }

  updateSettings(settings: SDBCameraSettings): void {
    this.#cameraName = settings.name;
    this.#startTime = settings.timelapseStartTime;
    this.#startOffsetSeconds = settings.timelapseStartOffsetSeconds ?? null;
    this.#endTime = settings.timelapseEndTime;
    this.#endOffsetSeconds = settings.timelapseEndOffsetSeconds ?? null;

    if (this.#intervalMinutes !== settings.timelapseInterval) {
      this.#intervalMinutes = settings.timelapseInterval;
      if (this.#timer) {
        clearTimeout(this.#timer);
        this.#timer = null;
      }
      this.scheduleNextExecution();
    }

    if (this.#enabled && !settings.timelapseEnabled) {
      this.#enabled = false;
      this.stop();
    } else if (!this.#enabled && settings.timelapseEnabled) {
      this.#enabled = true;
      this.start();
    }
  }

  private start(): void {
    if (this.#intervalMinutes == null) {
      return;
    }
    this.scheduleNextExecution();

    this.#logger.info(
      `Timelapse started, adding image every ${this.#intervalMinutes} ${this.#intervalMinutes > 1 ? "minutes" : "minute"}`,
    );
  }

  private stop(): void {
    if (this.#timer) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    this.#logger.info("Timelapse stopped");
  }

  private scheduleNextExecution(): void {
    if (!this.#enabled || this.#intervalMinutes == null) {
      return;
    }
    const intervalMs = this.#intervalMinutes * 60 * 1000;

    this.#timer = setTimeout(async () => {
      if (
        evaluateTimeWindow(
          new Date(),
          this.#timeExpressionResolver,
          this.#startTime,
          this.#startOffsetSeconds,
          this.#endTime,
          this.#endOffsetSeconds,
        )
      ) {
        await this.addImage();
      }

      this.scheduleNextExecution();
    }, intervalMs);
  }

  #getWindowStart(now: Date): Date | null {
    return resolveTimeWindowStart(
      now,
      this.#timeExpressionResolver,
      this.#startTime,
      this.#startOffsetSeconds,
      this.#endTime,
      this.#endOffsetSeconds,
    );
  }

  private addImage(): Promise<void> {
    return withRootSpanAsync(
      CAMERA_TIMELAPSE_CAPTURE_SPAN,
      { attributes: { "sproot.camera.id": this.#cameraId } },
      async () => {
        try {
          const now = new Date();
          const cameraName = (this.#cameraName ?? `camera-${this.#cameraId}`).replace(/\s+/g, "-");
          const fileName = `${cameraName}_${createTimeStampSuffix(now)}.jpg`;
          const dayDirectory = getCameraTimelapseDayDirectory(
            this.#cameraId,
            createDateStamp(this.#getWindowStart(now) ?? now),
          );

          await fs.promises.mkdir(dayDirectory, { recursive: true });
          await this.#addImageToTimelapseFunction(fileName, dayDirectory);
          this.#logger.info(`Added timelapse image ${fileName} to ${dayDirectory}`);
        } catch (error) {
          this.#logger.error("Failed to add timelapse image", {
            "sproot.camera.id": this.#cameraId,
            err: error,
          });
          throw error;
        }
      },
    );
  }

  [Symbol.dispose](): void {
    this.#enabled = false;
    this.stop();
  }
}

export default Timelapse;
