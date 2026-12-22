import express, { Request, Response } from "express";
import { endStreamWithSession } from "../middleware/EndStreamWithSession";
import { requireRole } from "../middleware/RequireRole";
import {
  getLatestImageAsync,
  streamHandlerAsync,
  clearAllImagesHandlerAsync,
  testHealthHandlerAsync,
  testLatestImageHandlerAsync,
  testStreamHandlerAsync,
} from "./handlers/CameraHandlers";
import {
  createCameraSettingsAsync,
  deleteCameraSettingsAsync,
  getCameraSettingsAsync,
  listCameraSettingsAsync,
  updateCameraSettingsAsync,
} from "./handlers/CameraSettingsHandlers";
import {
  getTimelapseArchiveAsync,
  getTimelapseDaysAsync,
  getTimelapseDayVideoAsync,
  getTimelapseVideoAsync,
} from "./handlers/TimelapseHandlers";

const router = express.Router();

router.get("/", async (req: Request, res: Response) => {
  const response = await listCameraSettingsAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.post("/", requireRole("admin"), async (req: Request, res: Response) => {
  const response = await createCameraSettingsAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.get("/:cameraId/settings", async (req: Request, res: Response) => {
  const response = await getCameraSettingsAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.patch("/:cameraId/settings", requireRole("admin"), async (req: Request, res: Response) => {
  const response = await updateCameraSettingsAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.delete("/:cameraId", requireRole("admin"), async (req: Request, res: Response) => {
  const response = await deleteCameraSettingsAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.get("/test/latest-image", requireRole("admin"), async (req: Request, res: Response) => {
  await testLatestImageHandlerAsync(req, res);
});

router.get(
  "/test/stream",
  requireRole("admin"),
  endStreamWithSession("admin"),
  async (req: Request, res: Response) => {
    await testStreamHandlerAsync(req, res);
  },
);

router.get("/test/health", requireRole("admin"), async (req: Request, res: Response) => {
  await testHealthHandlerAsync(req, res);
});

router.get(
  "/:cameraId/stream",
  endStreamWithSession("viewer"),
  async (req: Request, res: Response) => {
    await streamHandlerAsync(req, res);
  },
);

router.get("/:cameraId/latest-image", async (req: Request, res: Response) => {
  await getLatestImageAsync(req, res);
});

router.get("/:cameraId/timelapse/archive", async (req: Request, res: Response) => {
  await getTimelapseArchiveAsync(req, res);
});

router.get("/:cameraId/timelapse/video", async (req: Request, res: Response) => {
  await getTimelapseVideoAsync(req, res);
});

router.get("/:cameraId/timelapse/days", async (req: Request, res: Response) => {
  await getTimelapseDaysAsync(req, res);
});

router.get("/:cameraId/timelapse/days/:day/video", async (req: Request, res: Response) => {
  await getTimelapseDayVideoAsync(req, res);
});

router.delete(
  "/:cameraId/timelapse/images",
  requireRole("admin"),
  async (req: Request, res: Response) => {
    await clearAllImagesHandlerAsync(req, res);
  },
);

export default router;
