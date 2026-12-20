import express, { Request, Response } from "express";
import {
  addAsync,
  deleteAsync,
  getAllAsync,
  getByIdAsync,
  testAsync,
  updateAsync,
} from "./handlers/NotificationDestinationHandlers";

const router = express.Router();

router.get("/", async (req: Request, res: Response) => {
  const response = await getAllAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.post("/", async (req: Request, res: Response) => {
  const response = await addAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.get("/:notificationDestinationId", async (req: Request, res: Response) => {
  const response = await getByIdAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.patch("/:notificationDestinationId", async (req: Request, res: Response) => {
  const response = await updateAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.delete("/:notificationDestinationId", async (req: Request, res: Response) => {
  const response = await deleteAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.post("/:notificationDestinationId/test", async (req: Request, res: Response) => {
  const response = await testAsync(req, res);
  res.status(response.statusCode).json(response);
});

export default router;
