import express, { Request, Response } from "express";
import { endStreamWithSession } from "../middleware/EndStreamWithSession";
import { requireRole } from "../middleware/RequireRole";
import { powerOffHandler } from "./PowerOffHandlers";
import { systemStatusMonitorHandlerAsync } from "./StatusMonitorHandlers";
import {
  systemBackupCreateHandlerAsync,
  systemBackupCreateStatusHandlerAsync,
  systemBackupDownloadHandlerAsync,
  systemBackupListHandlerAsync,
  systemBackupRestoreHandlerAsync,
} from "./BackupHandlers";
import { logStreamHandler } from "./LogStreamHandler";

const router = express.Router();

router.post("/power-off", (req: Request, res: Response) => {
  const response = powerOffHandler(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/status", async (req: Request, res: Response) => {
  const response = await systemStatusMonitorHandlerAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/backups", requireRole("admin"), async (req: Request, res: Response) => {
  const response = await systemBackupListHandlerAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get(
  "/backups/download/:fileName",
  requireRole("admin"),
  async (req: Request, res: Response) => {
    await systemBackupDownloadHandlerAsync(req, res);
    return;
  },
);

router.post("/backups/restore", async (req: Request, res: Response) => {
  const response = await systemBackupRestoreHandlerAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.post("/backups/create", async (req: Request, res: Response) => {
  const response = await systemBackupCreateHandlerAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/backups/create/status", requireRole("admin"), async (_req: Request, res: Response) => {
  const response = await systemBackupCreateStatusHandlerAsync(res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/logs/stream", requireRole("admin"), endStreamWithSession("admin"), logStreamHandler);

export default router;
