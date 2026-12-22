import { Request, Response } from "express";
import { pipeline } from "stream/promises";
import winston from "winston";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { CameraManager } from "../../../../camera/CameraManager";
import { TimelapseArchiveResult } from "../../../../camera/TimelapseArchive";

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

export async function getTimelapseArchiveAsync(
  request: Request,
  response: Response,
): Promise<void> {
  const sendError = (statusCode: number, name: string, details: string[]) => {
    response.status(statusCode).json({
      statusCode,
      error: { name, url: request.originalUrl, details },
      ...response.locals["defaultProperties"],
    });
  };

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
    sendError(400, "Bad Request", problems);
    return;
  }

  const cameraManager = request.app.get(DI_KEYS.CameraManager) as CameraManager;
  const logger = request.app.get(DI_KEYS.Logger) as winston.Logger;
  let archive: TimelapseArchiveResult;
  try {
    archive = await cameraManager.openTimelapseArchiveAsync(cameraId, {
      ...(from !== undefined && { from }),
      ...(to !== undefined && { to }),
    });
  } catch (e) {
    logger.error("Error opening timelapse archive", { "sproot.camera.id": cameraId, err: e });
    sendError(500, "Internal Server Error", ["Could not create the timelapse archive"]);
    return;
  }

  if (archive.status === "empty") {
    sendError(404, "Not Found", ["No timelapse images available"]);
    return;
  }
  if (archive.status === "busy") {
    sendError(409, "Conflict", [
      "This camera's timelapse images are already being downloaded or cleaned up. Please try again later.",
    ]);
    return;
  }

  response.status(200);
  response.setHeader("Content-Type", "application/x-tar");
  response.setHeader("Content-Disposition", "attachment; filename=timelapse.tar");
  // Without this, nginx spools up to 1 GB of the archive to disk for a slow client.
  response.setHeader("X-Accel-Buffering", "no");
  try {
    // A failed archive drops the connection, so the client does not keep a partial file as complete.
    await pipeline(archive.stream, response);
  } catch (e) {
    logger.debug("Timelapse archive download ended early", {
      "sproot.camera.id": cameraId,
      err: e,
    });
  }
}
