import { createHash } from "crypto";
import { Request, Response } from "express";
import { FirmwareManager } from "../../../../system/FirmwareManager";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import {
  FirmwareManifest,
  FirmwareUpdateStart,
  FirmwareUpdateStatus,
} from "@sproot/common/api/v2/Schemas";
import { ISprootDB } from "../../../../database/ISprootDB";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import {
  isNewerFirmwareVersion,
  parseFirmwareManifest,
  parseFirmwareVersion,
} from "@sproot/common/esp32/FirmwareUpdate";
import { ConnectionStatus } from "@sproot/common/esp32/ConnectionStatus";
import { ESP32ConnectionRegistry } from "../../../../esp32/ESP32ConnectionRegistry";
import { ESP32RequestError } from "../../../../esp32/ESP32Connection";
import { success } from "../../ResponseHelpers";

export async function getESP32ManifestAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<FirmwareManifest> | ErrorResponse> {
  try {
    const parsed = parseFirmwareManifest(await FirmwareManager.ESP32.getESP32ManifestAsync());
    return parsed.valid
      ? success<FirmwareManifest>(res, 200, parsed.manifest)
      : malformedManifestResponse(req, res, parsed.message);
  } catch (e) {
    return errorResponse(
      req,
      res,
      500,
      "Internal Server Error",
      `Failed to retrieve ESP32 manifest: ${(e as Error).message}`,
    );
  }
}

export async function getESP32FirmwareBinaryAsync(
  request: Request,
  response: Response,
): Promise<void> {
  try {
    const data = await FirmwareManager.ESP32.getESP32FirmwareBinaryAsync();
    response.status(200);
    response.setHeader("Content-Type", "application/octet-stream");
    response.setHeader("Content-Disposition", "attachment; filename=firmware.bin");
    response.setHeader("Content-Length", data.size.toString());

    data.stream.on("error", (e) => {
      if (!response.headersSent) {
        response.status(500).json({
          statusCode: 500,
          error: {
            name: "Internal Server Error",
            url: request.originalUrl,
            details: [`Failed to retrieve ESP32: ${(e as Error).message}`],
          },
          ...response.locals["defaultProperties"],
        });
      } else {
        response.destroy();
      }
    });

    response.once("close", () => {
      data.stream.destroy();
    });

    data.stream.pipe(response);
  } catch (e) {
    response.status(500).json({
      statusCode: 500,
      error: {
        name: "Internal Server Error",
        url: request.originalUrl,
        details: [`Failed to retrieve ESP32: ${(e as Error).message}`],
      },
      ...response.locals["defaultProperties"],
    });
  }
}

export async function getESP32BootloaderBinaryAsync(
  request: Request,
  response: Response,
): Promise<void> {
  try {
    const data = await FirmwareManager.ESP32.getESP32BootloaderBinaryAsync();
    response.status(200);
    response.setHeader("Content-Type", "application/octet-stream");
    response.setHeader("Content-Disposition", "attachment; filename=bootloader.bin");
    response.setHeader("Content-Length", data.size.toString());

    data.stream.on("error", (e) => {
      if (!response.headersSent) {
        response.status(500).json({
          statusCode: 500,
          error: {
            name: "Internal Server Error",
            url: request.originalUrl,
            details: [`Failed to retrieve ESP32 bootloader: ${(e as Error).message}`],
          },
          ...response.locals["defaultProperties"],
        });
      } else {
        response.destroy();
      }
    });

    response.once("close", () => {
      data.stream.destroy();
    });

    data.stream.pipe(response);
  } catch (e) {
    response.status(500).json({
      statusCode: 500,
      error: {
        name: "Internal Server Error",
        url: request.originalUrl,
        details: [`Failed to retrieve ESP32 bootloader: ${(e as Error).message}`],
      },
      ...response.locals["defaultProperties"],
    });
  }
}

export async function getESP32PartitionsBinaryAsync(
  request: Request,
  response: Response,
): Promise<void> {
  try {
    const data = await FirmwareManager.ESP32.getESP32PartitionsBinaryAsync();
    response.status(200);
    response.setHeader("Content-Type", "application/octet-stream");
    response.setHeader("Content-Disposition", "attachment; filename=partitions.bin");
    response.setHeader("Content-Length", data.size.toString());

    data.stream.on("error", (e) => {
      if (!response.headersSent) {
        response.status(500).json({
          statusCode: 500,
          error: {
            name: "Internal Server Error",
            url: request.originalUrl,
            details: [`Failed to retrieve ESP32 partitions: ${(e as Error).message}`],
          },
          ...response.locals["defaultProperties"],
        });
      } else {
        response.destroy();
      }
    });

    response.once("close", () => {
      data.stream.destroy();
    });

    data.stream.pipe(response);
  } catch (e) {
    response.status(500).json({
      statusCode: 500,
      error: {
        name: "Internal Server Error",
        url: request.originalUrl,
        details: [`Failed to retrieve ESP32 partitions: ${(e as Error).message}`],
      },
      ...response.locals["defaultProperties"],
    });
  }
}

export async function getESP32ApplicationBinaryAsync(
  request: Request,
  response: Response,
): Promise<void> {
  try {
    const data = await FirmwareManager.ESP32.getESP32ApplicationBinaryAsync();
    response.status(200);
    response.setHeader("Content-Type", "application/octet-stream");
    response.setHeader("Content-Disposition", "attachment; filename=boot_app0.bin");
    response.setHeader("Content-Length", data.size.toString());

    data.stream.on("error", (e) => {
      if (!response.headersSent) {
        response.status(500).json({
          statusCode: 500,
          error: {
            name: "Internal Server Error",
            url: request.originalUrl,
            details: [`Failed to retrieve ESP32 application binary: ${(e as Error).message}`],
          },
          ...response.locals["defaultProperties"],
        });
      } else {
        response.destroy();
      }
    });

    response.once("close", () => {
      data.stream.destroy();
    });

    data.stream.pipe(response);
  } catch (e) {
    response.status(500).json({
      statusCode: 500,
      error: {
        name: "Internal Server Error",
        url: request.originalUrl,
        details: [`Failed to retrieve ESP32 application binary: ${(e as Error).message}`],
      },
      ...response.locals["defaultProperties"],
    });
  }
}

function errorResponse(
  request: Request,
  response: Response,
  statusCode: number,
  name: string,
  detail: string,
): ErrorResponse {
  return {
    statusCode,
    error: { name, url: request.originalUrl, details: [detail] },
    ...response.locals["defaultProperties"],
  };
}

function malformedManifestResponse(
  request: Request,
  response: Response,
  message: string,
): ErrorResponse {
  return errorResponse(
    request,
    response,
    500,
    "Internal Server Error",
    `The firmware manifest is malformed: ${message}.`,
  );
}

/** Finds the ESP32 subcontroller named by the `deviceId` path parameter, or the error response to send. */
async function findESP32Async(
  request: Request,
  response: Response,
): Promise<SDBSubcontroller | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const { deviceId } = request.params as { deviceId: string | undefined };
  const id = Number(deviceId);
  if (!Number.isInteger(id) || id < 1) {
    return errorResponse(request, response, 400, "Bad Request", "Invalid 'deviceId' parameter.");
  }

  let device: SDBSubcontroller | undefined;
  try {
    device = (await sprootDB.subcontrollers.getAllAsync()).find((d) => d.id === id);
  } catch {
    return errorResponse(
      request,
      response,
      503,
      "Service Unavailable",
      "Database connection failed.",
    );
  }
  if (!device) {
    return errorResponse(
      request,
      response,
      404,
      "Not Found",
      `Subcontroller with id ${id} not found.`,
    );
  }
  if (device.type !== "ESP32") {
    return errorResponse(
      request,
      response,
      400,
      "Bad Request",
      `Subcontroller with id ${id} is not an ESP32.`,
    );
  }
  return device;
}

/** The error response for a device without an established session. */
function notConnectedResponse(
  request: Request,
  response: Response,
  device: SDBSubcontroller,
  status: ConnectionStatus | undefined,
): ErrorResponse {
  const detail = status?.detail ? `: ${status.detail}` : "";
  switch (status?.state) {
    case "handshakeFailed":
      return errorResponse(
        request,
        response,
        502,
        "Handshake Failed",
        `${device.hostName} refused Sproot's key${detail}. Set it up over USB again.`,
      );
    case "oldFirmware":
      return errorResponse(
        request,
        response,
        409,
        "Conflict",
        `${device.hostName} runs firmware from before the encrypted connection. Flash it over USB.`,
      );
    case "notAdopted":
      return errorResponse(
        request,
        response,
        409,
        "Conflict",
        `${device.hostName} has not been set up. Set it up over USB.`,
      );
    default:
      return errorResponse(
        request,
        response,
        503,
        "Device Not Connected",
        `${device.hostName} is not connected (${status?.state ?? "no connection"}${detail}).`,
      );
  }
}

/**
 * Starts sending the published firmware over the device's encrypted connection. Replies once the device accepts
 * `updateBegin`; the chunks follow in the background and the update status reports them.
 */
export async function updateESP32FirmwareOTAAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<FirmwareUpdateStart> | ErrorResponse> {
  const device = await findESP32Async(request, response);
  if ("error" in device) {
    return device;
  }

  const registry = request.app.get(DI_KEYS.ESP32Connections) as ESP32ConnectionRegistry;
  const status = registry.statusOf(device.id);
  if (status?.state !== "connected") {
    return notConnectedResponse(request, response, device, status);
  }

  let manifest: FirmwareManifest;
  try {
    const parsed = parseFirmwareManifest(await FirmwareManager.ESP32.getESP32ManifestAsync());
    if (!parsed.valid) {
      return malformedManifestResponse(request, response, parsed.message);
    }
    manifest = parsed.manifest;
  } catch (e) {
    return errorResponse(
      request,
      response,
      500,
      "Internal Server Error",
      `Failed to read the firmware manifest: ${(e as Error).message}`,
    );
  }

  const currentVersion = status.version ?? "";
  if (
    parseFirmwareVersion(currentVersion) &&
    !isNewerFirmwareVersion(manifest.version, currentVersion)
  ) {
    return errorResponse(
      request,
      response,
      409,
      "Conflict",
      `${device.hostName} already runs ${currentVersion}, and Sproot has ${manifest.version}.`,
    );
  }

  let image: Buffer;
  try {
    image = await FirmwareManager.ESP32.readESP32FirmwareAsync();
  } catch (e) {
    return errorResponse(
      request,
      response,
      500,
      "Internal Server Error",
      `Failed to read the firmware: ${(e as Error).message}`,
    );
  }
  if (
    image.length !== manifest.size ||
    createHash("sha256").update(image).digest("hex") !== manifest.sha256.toLowerCase()
  ) {
    return errorResponse(
      request,
      response,
      500,
      "Internal Server Error",
      "The firmware does not match the size and SHA-256 in its manifest.",
    );
  }

  try {
    await registry.startUpdateAsync(
      device.id,
      image,
      { size: manifest.size, sha256: manifest.sha256 },
      manifest.version,
    );
  } catch (e) {
    if (!(e instanceof ESP32RequestError)) {
      return errorResponse(
        request,
        response,
        500,
        "Internal Server Error",
        `Failed to start the firmware update: ${(e as Error).message}`,
      );
    }
    switch (e.code) {
      case "busy":
        return errorResponse(request, response, 409, "Conflict", e.message);
      case "timeout":
        return errorResponse(request, response, 504, "Gateway Timeout", e.message);
      case "not_connected":
      case "disconnected":
        return notConnectedResponse(request, response, device, registry.statusOf(device.id));
      default:
        return errorResponse(
          request,
          response,
          502,
          "Firmware Update Failed",
          `${device.hostName} refused the update: ${e.code}: ${e.message}`,
        );
    }
  }

  return {
    statusCode: 202,
    content: {
      data: {
        message: `Updating ${device.hostName} to ${manifest.version}.`,
        update: updateStatusOf(registry, device),
      },
    },
    ...response.locals["defaultProperties"],
  };
}

export async function getESP32FirmwareUpdateStatusAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<FirmwareUpdateStatus> | ErrorResponse> {
  const device = await findESP32Async(request, response);
  if ("error" in device) {
    return device;
  }
  const registry = request.app.get(DI_KEYS.ESP32Connections) as ESP32ConnectionRegistry;
  return {
    statusCode: 200,
    content: { data: updateStatusOf(registry, device) },
    ...response.locals["defaultProperties"],
  };
}

function updateStatusOf(
  registry: ESP32ConnectionRegistry,
  device: SDBSubcontroller,
): FirmwareUpdateStatus {
  return registry.updateStatusOf(device.id) ?? { state: "idle", since: new Date().toISOString() };
}
