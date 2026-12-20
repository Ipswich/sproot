import express, { Request, Response } from "express";
import { getAsync } from "./handlers/NotificationEpisodeHandlers";

const router = express.Router();

router.get("/", async (req: Request, res: Response) => {
  const response = await getAsync(req, res);
  res.status(response.statusCode).json(response);
});

export default router;
