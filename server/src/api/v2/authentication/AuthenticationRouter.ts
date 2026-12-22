import express, { Request, Response } from "express";
import {
  createTokenAsync,
  getSessionAsync,
  loginAsync,
  logoutAsync,
} from "./handlers/AuthenticationHandlers";

const router = express.Router();

router.get("/session", async (req: Request, res: Response) => {
  const response = await getSessionAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.post("/login", async (req: Request, res: Response) => {
  const response = await loginAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.post("/token", async (req: Request, res: Response) => {
  const response = await createTokenAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.post("/logout", async (req: Request, res: Response) => {
  const response = await logoutAsync(req, res);
  res.status(response.statusCode).json(response);
});

export default router;
