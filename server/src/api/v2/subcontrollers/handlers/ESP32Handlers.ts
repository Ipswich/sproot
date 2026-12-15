import { Request, Response } from "express";
import { FirmwareManager } from "../../../../system/FirmwareManager";
import { SuccessResponse, ErrorResponse } from "@sproot/api/v2/Responses";
import { ISprootDB } from "../../../../database/ISprootDB";
import { SDBSubcontroller } from "@sproot/database/SDBSubcontroller";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import {
  FirmwareManifest,
  FirmwareUpdateStatus,
  isNewerFirmwareVersion,
  parseFirmwareManifest,
  parseFirmwareVersion,
} from "@sproot/common/esp32/FirmwareUpdate";
import { ConnectionStatus } from "@sproot/common/esp32/ConnectionStatus";
import { ESP32ConnectionRegistry } from "../../../../esp32/ESP32ConnectionRegistry";
import { ESP32RequestError } from "../../../../esp32/ESP32Connection";

export async function getESP32ManifestAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse | ErrorResponse> {
  let response: SuccessResponse | ErrorResponse;
  try {
    const manifest = await FirmwareManager.ESP32.getESP32ManifestAsync();
    response = {
      statusCode: 200,
      content: {
        data: manifest,
      },
      ...res.locals["defaultProperties"],
    };
  } catch (e) {
    response = {
      statusCode: 500,
      error: {
        name: "Internal Server Error",
        url: req.originalUrl,
        details: [`Failed to retrieve ESP32 manifest: ${(e as Error).message}`],
      },
      ...res.locals["defaultProperties"],
    };
  }
  return response;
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

    // Handle potential errors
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

    // Handle potential errors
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

    // Handle potential errors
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

    // Handle potential errors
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
 * The URL the device downloads the firmware from: this server as the request reached it. A request that reached
 * the gateway over HTTPS gets the gateway's plain HTTP port, since the image is checked by its SHA-256.
 */
export function firmwareDownloadUrl(request: Request, path: string): string | null {
  const host = request.get("host");
  if (!host) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(`http://${host}`);
  } catch {
    return null;
  }
  const forwardedProto = request.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwardedProto === "https") {
    url.port = "";
  }
  return `${url.origin}${path}`;
}

/** Starts a firmware update over the device's encrypted connection with the published firmware's size and SHA-256. */
export async function updateESP32FirmwareOTAAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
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
      return errorResponse(
        request,
        response,
        500,
        "Internal Server Error",
        `The firmware manifest is malformed: ${parsed.message}.`,
      );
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

  const url = firmwareDownloadUrl(request, manifest.path);
  if (!url) {
    return errorResponse(
      request,
      response,
      400,
      "Bad Request",
      "The request's Host header does not name this server.",
    );
  }

  try {
    await registry.startUpdateAsync(
      device.id,
      { url, size: manifest.size, sha256: manifest.sha256 },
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
        update: registry.updateStatusOf(device.id),
      },
    },
    ...response.locals["defaultProperties"],
  };
}

/** Returns the state of the device's latest firmware update over the network. */
export async function getESP32FirmwareUpdateStatusAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const device = await findESP32Async(request, response);
  if ("error" in device) {
    return device;
  }
  const registry = request.app.get(DI_KEYS.ESP32Connections) as ESP32ConnectionRegistry;
  const update: FirmwareUpdateStatus = registry.updateStatusOf(device.id) ?? {
    state: "idle",
    since: new Date().toISOString(),
  };
  return {
    statusCode: 200,
    content: { data: update },
    ...response.locals["defaultProperties"],
  };
}
