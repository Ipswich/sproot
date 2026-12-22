import express, { Request, Response } from "express";
import { requireRole } from "../middleware/RequireRole";
import {
  addAsync,
  changeOwnPasswordAsync,
  deleteAsync,
  getAllAsync,
  getByIdAsync,
  updateAsync,
} from "./handlers/UserHandlers";

const router = express.Router();

router.put("/me/password", async (req: Request, res: Response) => {
  const response = await changeOwnPasswordAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.use(requireRole("admin"));

router.get("/", async (req: Request, res: Response) => {
  const response = await getAllAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.post("/", async (req: Request, res: Response) => {
  const response = await addAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.get("/:userId", async (req: Request, res: Response) => {
  const response = await getByIdAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.patch("/:userId", async (req: Request, res: Response) => {
  const response = await updateAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.delete("/:userId", async (req: Request, res: Response) => {
  const response = await deleteAsync(req, res);
  res.status(response.statusCode).json(response);
});

export default router;
