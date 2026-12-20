import express, { Request, Response } from "express";

import {
  getAsync,
  getByIdAsync,
  addAsync,
  deleteAsync,
  updateAsync,
  getActiveNotificationsAsync,
  renderAsync,
  getPlaceholdersAsync,
  getMissingPlaceholdersAsync,
} from "./handlers/NotificationActionHandlers";

const router = express.Router();

router.get("/", async (req: Request, res: Response) => {
  const response = await getAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/active", async (req: Request, res: Response) => {
  const response = await getActiveNotificationsAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/placeholders", async (req: Request, res: Response) => {
  const response = await getPlaceholdersAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/missing-placeholders", async (req: Request, res: Response) => {
  const response = await getMissingPlaceholdersAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/:notificationActionId", async (req: Request, res: Response) => {
  const response = await getByIdAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.post("/", async (req: Request, res: Response) => {
  const response = await addAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.post("/render", async (req: Request, res: Response) => {
  const response = await renderAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.patch("/:notificationActionId", async (req: Request, res: Response) => {
  const response = await updateAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.delete("/:notificationActionId", async (req: Request, res: Response) => {
  const response = await deleteAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

export default router;
