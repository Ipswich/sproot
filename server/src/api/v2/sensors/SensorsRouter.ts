import express, { Request, Response } from "express";
import { requireRole } from "../middleware/RequireRole";
import { addAsync, deleteAsync, get, updateAsync } from "./handlers/SensorHandlers";
import { supportedModelsHandler } from "./handlers/SupportedModelsHandlers";
import { readingTypesHandler } from "./handlers/ReadingTypesHandler";
import { sensorDataQueryHandlerAsync } from "./handlers/SensorDataQueryHandler";
import { getAvailableDevices } from "./handlers/AvailableDevicesHandlers";

const router = express.Router();

router.get("/reading-types", (req: Request, res: Response) => {
  const response = readingTypesHandler(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/supported-models", (_req: Request, res: Response) => {
  const response = supportedModelsHandler(res);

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

router.get("/", (req: Request, res: Response) => {
  const response = get(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/:id/data", async (req: Request, res: Response) => {
  const response = await sensorDataQueryHandlerAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/:sensorId", (req: Request, res: Response) => {
  const response = get(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.post("/", async (req: Request, res: Response) => {
  const response = await addAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.patch("/:sensorId", async (req: Request, res: Response) => {
  const response = await updateAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.delete("/:sensorId", async (req: Request, res: Response) => {
  const response = await deleteAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

export default router;
