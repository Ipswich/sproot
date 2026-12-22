import express, { Request, Response } from "express";
import { requireRole } from "../middleware/RequireRole";
import { supportedModelsHandler } from "./handlers/SupportedModelsHandlers";
import { addAsync, deleteAsync, get, updateAsync } from "./handlers/OutputHandlers";
import { setControlModeAsync, setManualStateAsync } from "./handlers/OutputStateHandlers";
import { outputDataQueryHandlerAsync } from "./handlers/OutputDataQueryHandler";
import { getAvailableDevices } from "./handlers/AvailableDevicesHandlers";

const router = express.Router();

router.get("/supported-models", (_req: Request, res: Response) => {
  const response = supportedModelsHandler(res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/", (req: Request, res: Response) => {
  const response = get(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/:id/data", async (req: Request, res: Response) => {
  const response = await outputDataQueryHandlerAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/:outputId", (req: Request, res: Response) => {
  const response = get(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.post("/", requireRole("admin"), async (req: Request, res: Response) => {
  const response = await addAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.patch("/:outputId", requireRole("admin"), async (req: Request, res: Response) => {
  const response = await updateAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.delete("/:outputId", requireRole("admin"), async (req: Request, res: Response) => {
  const response = await deleteAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.put("/:outputId/control-mode", async (req: Request, res: Response) => {
  const response = await setControlModeAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.put("/:outputId/manual-state", async (req: Request, res: Response) => {
  const response = await setManualStateAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get(
  "/available-devices/:model",
  requireRole("admin"),
  async (req: Request, res: Response) => {
    const response = await getAvailableDevices(req, res);

    res.status(response.statusCode).json(response);
    return;
  },
);

export default router;
