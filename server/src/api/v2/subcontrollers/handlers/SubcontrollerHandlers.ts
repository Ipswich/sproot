import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { MdnsService } from "../../../../system/MdnsService";
import { ISprootDB } from "../../../../database/ISprootDB";
import { randomBytes } from "crypto";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { ISubcontrollerHotspotPassword } from "@sproot/common/system/ISubcontroller";
import { DEVICE_KEY_BYTES, PROTOCOL_VERSION } from "@sproot/common/esp32/Protocol";
import { ESP32ConnectionRegistry } from "../../../../esp32/ESP32ConnectionRegistry";
import { SensorList } from "../../../../sensors/list/SensorList";
import { OutputList } from "../../../../outputs/list/OutputList";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";

export async function getSubcontrollerHandlerAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const mdnsService = request.app.get(DI_KEYS.MdnsService) as MdnsService;

  try {
    const recognizedDevices = await sprootDB.subcontrollers.getAllAsync();

    const returnData = {
      recognized: recognizedDevices.map((device) => {
        const {
          deviceKey: _deviceKey,
          pendingDeviceKey: _pendingDeviceKey,
          hotspotPassword: _hotspotPassword,
          pendingHotspotPassword: _pendingHotspotPassword,
          ...deviceWithoutSecrets
        } = device;
        return deviceWithoutSecrets;
      }),
      unrecognized: mdnsService.devices.filter((service) => {
        return !recognizedDevices.some((device) => device.hostName === service.hostName);
      }),
    };

    return {
      statusCode: 200,
      content: {
        data: returnData,
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return {
      statusCode: 500,
      error: {
        name: "Internal Server Error",
        url: request.originalUrl,
        details: ["Failed to retrieve subcontrollers.", (error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
}

export async function getSubcontrollerOnlineAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const esp32Connections = request.app.get(DI_KEYS.ESP32Connections) as ESP32ConnectionRegistry;
  const { deviceId } = request.params;

  let device: SDBSubcontroller | undefined;
  try {
    device = (await sprootDB.subcontrollers.getAllAsync()).find(
      (device) => device.id.toString() === deviceId,
    );
  } catch {
    return {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [`Database connection failed.`],
      },
      ...response.locals["defaultProperties"],
    };
  }

  if (!device) {
    return {
      statusCode: 404,
      error: {
        name: "Not Found",
        url: request.originalUrl,
        details: [`Subcontroller with id ${deviceId} not found.`],
      },
      ...response.locals["defaultProperties"],
    };
  }

  const status = esp32Connections.statusOf(device.id);
  const online = status?.state === "connected";
  return {
    statusCode: 200,
    content: {
      data: {
        online,
        ...(online && status.version ? { version: status.version } : {}),
        ...(status ? { status } : {}),
      },
    },
    ...response.locals["defaultProperties"],
  };
}

/**
 * Returns the password of a subcontroller's setup hotspot, which the user needs to join it when it
 * can't reach Wi-Fi.
 */
export async function getSubcontrollerHotspotPasswordAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const { deviceId } = request.params as { deviceId: string | undefined };

  const id = Number(deviceId);
  if (!Number.isInteger(id) || id < 1) {
    return {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: ["Invalid 'id' parameter."],
      },
      ...response.locals["defaultProperties"],
    };
  }

  let device: SDBSubcontroller | undefined;
  try {
    device = (await sprootDB.subcontrollers.getAllAsync()).find((device) => device.id === id);
  } catch {
    return {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [`Database connection failed.`],
      },
      ...response.locals["defaultProperties"],
    };
  }

  if (!device) {
    return {
      statusCode: 404,
      error: {
        name: "Not Found",
        url: request.originalUrl,
        details: [`Subcontroller with id ${id} not found.`],
      },
      ...response.locals["defaultProperties"],
    };
  }

  const data: ISubcontrollerHotspotPassword = { hotspotPassword: device.hotspotPassword };
  return {
    statusCode: 200,
    content: { data },
    ...response.locals["defaultProperties"],
  };
}

export async function postSubcontrollerHandlerAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const { name, hostName } = request.body;

  const errorStrings: string[] = [];
  if (!name || typeof name !== "string") {
    errorStrings.push("Invalid or missing 'name' field.");
  }
  if (!hostName || typeof hostName !== "string") {
    errorStrings.push("Invalid or missing 'address' field.");
  }

  if (errorStrings.length > 0) {
    return {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: errorStrings,
      },
      ...response.locals["defaultProperties"],
    };
  }

  try {
    const newDevice = {
      name,
      hostName,
      type: "ESP32",
      deviceKey: null,
      pendingDeviceKey: null,
      hotspotPassword: null,
      pendingHotspotPassword: null,
    } as SDBSubcontroller;
    const id = await sprootDB.subcontrollers.addAsync(newDevice);
    await esp32ConnectionsFrom(request).rebuildAsync(id);

    return {
      statusCode: 201,
      content: {
        data: { id, name: newDevice.name, hostName: newDevice.hostName },
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return {
      statusCode: 500,
      error: {
        name: "Internal Server Error",
        url: request.originalUrl,
        details: ["Failed to add subcontroller.", (error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
}

export async function patchSubcontrollerHandlerAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const { deviceId } = request.params as { deviceId: string | undefined };
  const { name } = request.body;

  const errorStrings: string[] = [];
  const id = parseInt(deviceId ?? "", 10);
  if (isNaN(id)) {
    return {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: ["Invalid 'id' parameter."],
      },
      ...response.locals["defaultProperties"],
    };
  }

  try {
    if (name && typeof name !== "string") {
      errorStrings.push("Invalid 'name' field.");
    }

    if (errorStrings.length > 0) {
      return {
        statusCode: 400,
        error: {
          name: "Bad Request",
          url: request.originalUrl,
          details: errorStrings,
        },
        ...response.locals["defaultProperties"],
      };
    }

    const deviceFromDBs = (await sprootDB.subcontrollers.getAllAsync()).filter(
      (device) => device.id === id,
    );
    if (deviceFromDBs.length === 0) {
      return {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`subcontroller with id ${id} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
    }
    const updatedDevice = deviceFromDBs[0]!;
    updatedDevice.name = name ?? updatedDevice.name;

    await sprootDB.subcontrollers.updateAsync(updatedDevice);
    const {
      deviceKey: _deviceKey,
      pendingDeviceKey: _pendingDeviceKey,
      hotspotPassword: _hotspotPassword,
      pendingHotspotPassword: _pendingHotspotPassword,
      ...deviceWithoutSecrets
    } = updatedDevice;

    return {
      statusCode: 200,
      content: {
        data: deviceWithoutSecrets,
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return {
      statusCode: 500,
      error: {
        name: "Internal Server Error",
        url: request.originalUrl,
        details: ["Failed to update subcontroller.", (error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
}

export async function deleteSubcontrollerAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const { deviceId } = request.params as { deviceId: string | undefined };

  const id = parseInt(deviceId as string, 10);
  if (isNaN(id)) {
    return {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: ["Invalid 'id' parameter."],
      },
      ...response.locals["defaultProperties"],
    };
  }

  try {
    const rowsDeleted = await sprootDB.subcontrollers.deleteAsync(id);
    if (rowsDeleted === 0) {
      return {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`subcontroller with id ${id} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
    }
    const esp32Connections = esp32ConnectionsFrom(request);
    const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
    const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
    // Disposing the deleted outputs turns their channels off through the connection, so it runs before the
    // connection closes. Without a connection they cannot reach the device, and the delete does not wait for them.
    const connected = esp32Connections.statusOf(id)?.state === "connected";
    if (connected) {
      await outputList.regenerateAsync();
    }
    await esp32Connections.removeAsync(id);
    void Promise.all([
      sensorList.regenerateAsync(),
      ...(connected ? [] : [outputList.regenerateAsync()]),
    ]);

    return {
      statusCode: 200,
      content: {
        data: `subcontroller with id ${id} deleted successfully.`,
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return {
      statusCode: 500,
      error: {
        name: "Internal Server Error",
        url: request.originalUrl,
        details: ["Failed to delete subcontroller.", (error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
}

const MAX_HOST_NAME_LENGTH = 63;
const MAX_VERSION_LENGTH = 32;
const HOTSPOT_PASSWORD_BYTES = 12;

/**
 * Creates or updates the subcontroller for a device read over USB and gives it a new pending key and hotspot
 * password for the client to provision onto the device. The pending key becomes the device key after the first
 * handshake that uses it, and the pending hotspot password becomes the hotspot password then or when the client
 * reports that the device accepted it.
 *
 * The device reports its bare host name; the subcontroller stores the mDNS name ending in `.local`, as discovery does.
 */
export async function adoptESP32HandlerAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const { hostName, version, protocol, name } = (request.body ?? {}) as Record<string, unknown>;

  const errorStrings: string[] = [];
  if (
    typeof hostName !== "string" ||
    hostName.length === 0 ||
    hostName.length > MAX_HOST_NAME_LENGTH
  ) {
    errorStrings.push(
      `Invalid or missing 'hostName' field: expected 1 to ${MAX_HOST_NAME_LENGTH} characters.`,
    );
  }
  if (typeof version !== "string" || version.length === 0 || version.length > MAX_VERSION_LENGTH) {
    errorStrings.push(
      `Invalid or missing 'version' field: expected 1 to ${MAX_VERSION_LENGTH} characters.`,
    );
  }
  if (typeof protocol !== "number" || !Number.isInteger(protocol)) {
    errorStrings.push("Invalid or missing 'protocol' field.");
  } else if (protocol !== PROTOCOL_VERSION) {
    errorStrings.push(
      `Unsupported protocol ${protocol}: this Sproot speaks protocol ${PROTOCOL_VERSION}.`,
    );
  }
  if (name !== undefined && (typeof name !== "string" || name.length === 0)) {
    errorStrings.push("Invalid 'name' field.");
  }

  if (errorStrings.length > 0) {
    return {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: errorStrings,
      },
      ...response.locals["defaultProperties"],
    };
  }

  const deviceName = (hostName as string).replace(/\.local$/i, "");
  const mdnsHostName = `${deviceName}.local`;
  const key = randomBytes(DEVICE_KEY_BYTES).toString("hex");
  const apPassword = randomBytes(HOTSPOT_PASSWORD_BYTES).toString("base64url");

  try {
    const existing = (await sprootDB.subcontrollers.getAllAsync()).find(
      (device) => device.hostName.toLowerCase() === mdnsHostName.toLowerCase(),
    );
    if (existing && existing.type !== "ESP32") {
      return {
        statusCode: 409,
        error: {
          name: "Conflict",
          url: request.originalUrl,
          details: [`Subcontroller ${mdnsHostName} exists and is not an ESP32.`],
        },
        ...response.locals["defaultProperties"],
      };
    }

    let id: number;
    if (existing) {
      id = existing.id;
      await sprootDB.subcontrollers.setPendingDeviceKeyAsync(id, key, apPassword);
    } else {
      id = await sprootDB.subcontrollers.addAsync({
        name: (name as string | undefined) ?? deviceName,
        hostName: mdnsHostName,
        type: "ESP32",
        deviceKey: null,
        pendingDeviceKey: key,
        hotspotPassword: null,
        pendingHotspotPassword: apPassword,
      } as SDBSubcontroller);
    }
    await esp32ConnectionsFrom(request).rebuildAsync(id);

    return {
      statusCode: existing ? 200 : 201,
      content: {
        data: { id, key, apPassword },
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    return {
      statusCode: 500,
      error: {
        name: "Internal Server Error",
        url: request.originalUrl,
        details: ["Failed to adopt subcontroller.", (error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
}

/**
 * Records that the device accepted the settings from adoption over USB, so its pending hotspot password becomes the
 * one shown to the user. `apPassword` must be the pending one, so a report from a superseded setup changes nothing.
 */
export async function confirmESP32ProvisionedHandlerAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const { deviceId } = request.params as { deviceId: string | undefined };
  const { apPassword } = (request.body ?? {}) as Record<string, unknown>;

  const errorStrings: string[] = [];
  const id = Number(deviceId);
  if (!Number.isInteger(id) || id < 1) {
    errorStrings.push("Invalid 'deviceId' parameter.");
  }
  if (typeof apPassword !== "string" || apPassword.length === 0) {
    errorStrings.push("Invalid or missing 'apPassword' field.");
  }
  if (errorStrings.length > 0) {
    return {
      statusCode: 400,
      error: { name: "Bad Request", url: request.originalUrl, details: errorStrings },
      ...response.locals["defaultProperties"],
    };
  }

  let device: SDBSubcontroller | undefined;
  try {
    device = (await sprootDB.subcontrollers.getAllAsync()).find((device) => device.id === id);
    if (!device) {
      return {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Subcontroller with id ${id} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
    }
    if (device.hotspotPassword === apPassword && device.pendingHotspotPassword == null) {
      return confirmedResponse(response);
    }
    const updated = await sprootDB.subcontrollers.confirmPendingHotspotPasswordAsync(
      id,
      apPassword as string,
    );
    if (updated === 0) {
      return {
        statusCode: 409,
        error: {
          name: "Conflict",
          url: request.originalUrl,
          details: [
            `The hotspot password is not the one awaiting confirmation for subcontroller ${id}; a newer setup replaced it.`,
          ],
        },
        ...response.locals["defaultProperties"],
      };
    }
  } catch (error) {
    return {
      statusCode: 500,
      error: {
        name: "Internal Server Error",
        url: request.originalUrl,
        details: ["Failed to confirm the hotspot password.", (error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return confirmedResponse(response);
}

function confirmedResponse(response: Response): SuccessResponse {
  return {
    statusCode: 200,
    content: { data: { confirmed: true } },
    ...response.locals["defaultProperties"],
  };
}

function esp32ConnectionsFrom(request: Request): ESP32ConnectionRegistry {
  return request.app.get(DI_KEYS.ESP32Connections) as ESP32ConnectionRegistry;
}
