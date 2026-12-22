import express, { Request, Response } from "express";
import { requireRole } from "../middleware/RequireRole";

import {
  getSubcontrollerHandlerAsync,
  getSubcontrollerOnlineAsync,
  getSubcontrollerHotspotPasswordAsync,
  postSubcontrollerHandlerAsync,
  patchSubcontrollerHandlerAsync,
  deleteSubcontrollerAsync,
  adoptESP32HandlerAsync,
  confirmESP32ProvisionedHandlerAsync,
} from "./handlers/SubcontrollerHandlers";

import {
  getESP32ApplicationBinaryAsync,
  getESP32BootloaderBinaryAsync,
  getESP32FirmwareBinaryAsync,
  getESP32ManifestAsync,
  getESP32PartitionsBinaryAsync,
  getESP32FirmwareUpdateStatusAsync,
  updateESP32FirmwareOTAAsync,
} from "./handlers/ESP32Handlers";

const router = express.Router();

router.get("/", async (req: Request, res: Response) => {
  const response = await getSubcontrollerHandlerAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.post("/", async (req: Request, res: Response) => {
  const response = await postSubcontrollerHandlerAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.post("/esp32/adopt", async (req: Request, res: Response) => {
  const response = await adoptESP32HandlerAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.post("/:deviceId/esp32/provisioned", async (req: Request, res: Response) => {
  const response = await confirmESP32ProvisionedHandlerAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.patch("/:deviceId", async (req: Request, res: Response) => {
  const response = await patchSubcontrollerHandlerAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.delete("/:deviceId", async (req: Request, res: Response) => {
  const response = await deleteSubcontrollerAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/:deviceId/connection-status", async (req: Request, res: Response) => {
  const response = await getSubcontrollerOnlineAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get(
  "/:deviceId/hotspot-password",
  requireRole("admin"),
  async (req: Request, res: Response) => {
    const response = await getSubcontrollerHotspotPasswordAsync(req, res);

    res.status(response.statusCode).json(response);
    return;
  },
);

router.get("/firmware/esp32/manifest", async (req: Request, res: Response) => {
  const response = await getESP32ManifestAsync(req, res);
  res.status(response.statusCode).json(response);
});

router.get("/firmware/esp32/binary", async (req: Request, res: Response) => {
  await getESP32FirmwareBinaryAsync(req, res);
});

router.get("/firmware/esp32/bootloader", async (req: Request, res: Response) => {
  await getESP32BootloaderBinaryAsync(req, res);
});

router.get("/firmware/esp32/partitions", async (req: Request, res: Response) => {
  await getESP32PartitionsBinaryAsync(req, res);
});

router.get("/firmware/esp32/application", async (req: Request, res: Response) => {
  await getESP32ApplicationBinaryAsync(req, res);
});

router.post("/firmware/esp32/ota-update/:deviceId", async (req: Request, res: Response) => {
  const response = await updateESP32FirmwareOTAAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

router.get("/firmware/esp32/ota-update/:deviceId", async (req: Request, res: Response) => {
  const response = await getESP32FirmwareUpdateStatusAsync(req, res);

  res.status(response.statusCode).json(response);
  return;
});

export default router;
