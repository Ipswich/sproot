import { Request, Response } from "express";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import winston from "winston";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { CameraManager } from "../../../../camera/CameraManager";
import { TimelapseArchiveResult, TimelapseDateRange } from "../../../../camera/TimelapseArchive";
import { TimelapseDay } from "@sproot/common/camera/TimelapseDay";
import { TimelapseVideoResult } from "../../../../camera/TimelapseVideos";

function getCameraId(request: Request): number | null {
  const rawCameraId = request.params["cameraId"];
  const cameraId = Array.isArray(rawCameraId) ? rawCameraId[0] : rawCameraId;
  const parsed = Number.parseInt(cameraId ?? "", 10);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return null;
  }

  return parsed;
}

/** Returns undefined when the parameter is absent and null when it is not a real YYYY-MM-DD date. */
function parseDate(value: unknown): string | undefined | null {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : null;
}

function sendError(
  request: Request,
  response: Response,
  statusCode: number,
  name: string,
  details: string[],
): void {
  response.status(statusCode).json({
    statusCode,
    error: { name, url: request.originalUrl, details },
    ...response.locals["defaultProperties"],
  });
}

/** Reads the camera id and date range of a download, or sends a 400 and returns null. */
function readDownloadRequest(
  request: Request,
  response: Response,
): { cameraId: number; range: TimelapseDateRange } | null {
  const cameraId = getCameraId(request);
  const from = parseDate(request.query["from"]);
  const to = parseDate(request.query["to"]);
  const problems: string[] = [];
  if (cameraId === null) {
    problems.push("cameraId must be a positive integer");
  }
  if (from === null) {
    problems.push("from must be a date in YYYY-MM-DD format");
  }
  if (to === null) {
    problems.push("to must be a date in YYYY-MM-DD format");
  }
  if (from && to && from > to) {
    problems.push("from must not be after to");
  }
  if (cameraId === null || from === null || to === null || problems.length > 0) {
    sendError(request, response, 400, "Bad Request", problems);
    return null;
  }

  return {
    cameraId,
    range: { ...(from !== undefined && { from }), ...(to !== undefined && { to }) },
  };
}

/** A download that fails part way drops the connection, so a partial file is not kept as complete. */
async function sendDownloadAsync(
  request: Request,
  response: Response,
  cameraId: number,
  stream: Readable,
  headers: Record<string, string>,
): Promise<void> {
  const logger = request.app.get(DI_KEYS.Logger) as winston.Logger;
  response.status(200);
  // Without this, nginx spools up to 1 GB of the download to disk for a slow client.
  response.setHeader("X-Accel-Buffering", "no");
  for (const [name, value] of Object.entries(headers)) {
    response.setHeader(name, value);
  }
  try {
    await pipeline(stream, response);
  } catch (e) {
    logger.debug("Timelapse download ended early", { "sproot.camera.id": cameraId, err: e });
  }
}

export async function getTimelapseArchiveAsync(
  request: Request,
  response: Response,
): Promise<void> {
  const download = readDownloadRequest(request, response);
  if (!download) {
    return;
  }

  const { cameraId, range } = download;
  const cameraManager = request.app.get(DI_KEYS.CameraManager) as CameraManager;
  const logger = request.app.get(DI_KEYS.Logger) as winston.Logger;
  let archive: TimelapseArchiveResult;
  try {
    archive = await cameraManager.openTimelapseArchiveAsync(cameraId, range);
  } catch (e) {
    logger.error("Error opening timelapse archive", { "sproot.camera.id": cameraId, err: e });
    sendError(request, response, 500, "Internal Server Error", [
      "Could not create the timelapse archive",
    ]);
    return;
  }

  if (archive.status === "empty") {
    sendError(request, response, 404, "Not Found", ["No timelapse images available"]);
    return;
  }
  if (archive.status === "busy") {
    sendError(request, response, 409, "Conflict", [
      "This camera's timelapse images are already being downloaded or cleaned up. Please try again later.",
    ]);
    return;
  }

  await sendDownloadAsync(request, response, cameraId, archive.stream, {
    "Content-Type": "application/x-tar",
    "Content-Disposition": "attachment; filename=timelapse.tar",
  });
}

export async function getTimelapseVideoAsync(request: Request, response: Response): Promise<void> {
  const download = readDownloadRequest(request, response);
  if (!download) {
    return;
  }

  const { cameraId, range } = download;
  const cameraManager = request.app.get(DI_KEYS.CameraManager) as CameraManager;
  const logger = request.app.get(DI_KEYS.Logger) as winston.Logger;
  let video: TimelapseVideoResult;
  try {
    video = await cameraManager.openTimelapseVideoAsync(cameraId, range);
  } catch (e) {
    logger.error("Error opening timelapse video", { "sproot.camera.id": cameraId, err: e });
    sendError(request, response, 500, "Internal Server Error", [
      "Could not create the timelapse video",
    ]);
    return;
  }

  if (video.status === "empty") {
    sendError(request, response, 404, "Not Found", ["No timelapse videos available"]);
    return;
  }
  if (video.status === "busy") {
    sendError(request, response, 409, "Conflict", [
      "This camera's timelapse video is already being prepared or cleaned up. Please try again later.",
    ]);
    return;
  }

  const { firstDay, lastDay } = video;
  const days = firstDay === lastDay ? firstDay : `${firstDay}_${lastDay}`;
  await sendDownloadAsync(request, response, cameraId, video.stream, {
    "Content-Type": "video/mp4",
    "Content-Length": String(video.bytes),
    "Content-Disposition": `attachment; filename=timelapse_${days}.mp4`,
  });
}

export async function getTimelapseDaysAsync(request: Request, response: Response): Promise<void> {
  const cameraId = getCameraId(request);
  if (cameraId === null) {
    sendError(request, response, 400, "Bad Request", ["cameraId must be a positive integer"]);
    return;
  }

  const cameraManager = request.app.get(DI_KEYS.CameraManager) as CameraManager;
  let days: TimelapseDay[] | null;
  try {
    days = await cameraManager.getTimelapseDaysAsync(cameraId);
  } catch (e) {
    const logger = request.app.get(DI_KEYS.Logger) as winston.Logger;
    logger.error("Error listing timelapse days", { "sproot.camera.id": cameraId, err: e });
    sendError(request, response, 500, "Internal Server Error", [
      "Could not list the timelapse days",
    ]);
    return;
  }
  if (days === null) {
    sendError(request, response, 404, "Not Found", [`Camera with ID ${cameraId} not found`]);
    return;
  }

  response.status(200).json({
    statusCode: 200,
    content: { data: days },
    ...response.locals["defaultProperties"],
  });
}

/** Sends one day's video for playing in the browser, which asks for parts of it when seeking. */
export async function getTimelapseDayVideoAsync(
  request: Request,
  response: Response,
): Promise<void> {
  const cameraId = getCameraId(request);
  const day = parseDate(request.params["day"]);
  if (cameraId === null || !day) {
    sendError(request, response, 400, "Bad Request", [
      ...(cameraId === null ? ["cameraId must be a positive integer"] : []),
      ...(day ? [] : ["day must be a date in YYYY-MM-DD format"]),
    ]);
    return;
  }

  const cameraManager = request.app.get(DI_KEYS.CameraManager) as CameraManager;
  const logger = request.app.get(DI_KEYS.Logger) as winston.Logger;
  const sendNotFound = () =>
    sendError(request, response, 404, "Not Found", [`No timelapse video available for ${day}`]);
  try {
    const videoPath = await cameraManager.getTimelapseDayVideoPathAsync(cameraId, day);
    if (videoPath === null) {
      sendNotFound();
      return;
    }
    await sendFileAsync(response, videoPath);
  } catch (e) {
    if (response.headersSent || request.destroyed) {
      logger.debug("Timelapse playback ended early", { "sproot.camera.id": cameraId, err: e });
      return;
    }
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      sendNotFound();
      return;
    }
    if ((e as { status?: number }).status === 416) {
      // Already set to the video's type, which the JSON error would otherwise keep.
      response.removeHeader("Content-Type");
      sendError(request, response, 416, "Range Not Satisfiable", [
        "The requested range is outside the video",
      ]);
      return;
    }
    logger.error("Error sending timelapse video", { "sproot.camera.id": cameraId, err: e });
    sendError(request, response, 500, "Internal Server Error", [
      "Could not read the timelapse video",
    ]);
  }
}

function sendFileAsync(response: Response, filePath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    response.sendFile(
      filePath,
      { dotfiles: "allow", headers: { "Cache-Control": "private, no-cache" } },
      (err?: Error) => (err ? reject(err) : resolve()),
    );
  });
}
