import express, { NextFunction, Request, Response } from "express";
import type { AuthenticationService } from "../../../authentication/AuthenticationService";
import { DI_KEYS } from "../../../utils/DependencyInjectionConstants";
import { requireRole } from "../middleware/RequireRole";
import { validateRequest } from "../RequestValidation";
import { error } from "../ResponseHelpers";
import {
  addAsync,
  changeOwnPasswordAsync,
  deleteAsync,
  getAllAsync,
  getByIdAsync,
  updateAsync,
} from "./handlers/UserHandlers";

const router = express.Router();

// While authentication is off nobody is known to be an admin, and an account added then would still
// work after it is turned on.
router.use((req: Request, res: Response, next: NextFunction) => {
  if ((req.app.get(DI_KEYS.AuthenticationService) as AuthenticationService).enabled) {
    next();
    return;
  }
  res.status(501).json(error(req, res, 501, "Not Implemented", ["Authentication is not enabled."]));
});

router.put("/me/password", validateRequest, async (req: Request, res: Response) => {
  const response = await changeOwnPasswordAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.use(requireRole("admin"), validateRequest);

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
