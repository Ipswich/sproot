import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { MdnsService } from "../../../../system/MdnsService";
import { ISprootDB } from "../../../../database/ISprootDB";
import { randomBytes } from "crypto";
import winston from "winston";
import { detachFromTrace } from "../../../../telemetry/Spans";
import { Subcontroller } from "../../../../subcontrollers/Subcontroller";
import {
  ESP32Adoption,
  ESP32AdoptionRequest,
  ESP32ProvisionedReport,
  ESP32ProvisionedResult,
  Subcontroller as SubcontrollerResponse,
  SubcontrollerConnectionStatus,
  SubcontrollerCreate,
  SubcontrollerHotspotPassword,
  SubcontrollerList,
  SubcontrollerUpdate,
} from "@sproot/common/api/v2/Schemas";
import { DEVICE_KEY_BYTES, PROTOCOL_VERSION } from "@sproot/common/esp32/Protocol";
import { ESP32ConnectionRegistry } from "../../../../esp32/ESP32ConnectionRegistry";
import { SensorList } from "../../../../sensors/list/SensorList";
import { OutputList } from "../../../../outputs/list/OutputList";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { badRequest } from "../../ResponseHelpers";
import { toSubcontrollerResponse } from "../toSubcontrollerResponse";

export async function getSubcontrollerHandlerAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<SubcontrollerList> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const mdnsService = request.app.get(DI_KEYS.MdnsService) as MdnsService;

  try {
    const recognizedDevices = await sprootDB.subcontrollers.getAllAsync();

    const returnData: SubcontrollerList = {
      recognized: recognizedDevices.map(toSubcontrollerResponse),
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
): Promise<SuccessResponse<SubcontrollerConnectionStatus> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const esp32Connections = request.app.get(DI_KEYS.ESP32Connections) as ESP32ConnectionRegistry;
  const id = Number(request.params["deviceId"]);

  let device: Subcontroller | undefined;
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
): Promise<SuccessResponse<SubcontrollerHotspotPassword> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const id = Number(request.params["deviceId"]);

  let device: Subcontroller | undefined;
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

  const data: SubcontrollerHotspotPassword = { hotspotPassword: device.hotspotPassword };
  return {
    statusCode: 200,
    content: { data },
    ...response.locals["defaultProperties"],
  };
}

export async function postSubcontrollerHandlerAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<SubcontrollerResponse> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const { name, hostName }: SubcontrollerCreate = request.body;
  if (name.trim() === "") {
    return badRequest(request, response, ["name must not be empty"]);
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
    } as Subcontroller;
    const id = await sprootDB.subcontrollers.addAsync(newDevice);
    await esp32ConnectionsFrom(request).rebuildAsync(id);

    return {
      statusCode: 201,
      content: {
        data: toSubcontrollerResponse({ ...newDevice, id }),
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
): Promise<SuccessResponse<SubcontrollerResponse> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const id = Number(request.params["deviceId"]);
  const { name }: SubcontrollerUpdate = request.body;
  if (name?.trim() === "") {
    return badRequest(request, response, ["name must not be empty"]);
  }

  try {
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

    return {
      statusCode: 200,
      content: {
        data: toSubcontrollerResponse(updatedDevice),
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
): Promise<SuccessResponse<string> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const id = Number(request.params["deviceId"]);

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
    await removeFromRunningDevicesAsync(request, id);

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

const REMOVAL_RETRY_INITIAL_DELAY_MS = 1000;
const REMOVAL_RETRY_MAX_DELAY_MS = 30000;

/**
 * Closes the connection of a deleted subcontroller and makes the running sensors and outputs drop it. Failures are
 * only logged, because the subcontroller stays deleted. The connection of a connected device stays open, with its
 * failsafe values in place, until its outputs are off; when that fails, it is tried again in the background.
 */
async function removeFromRunningDevicesAsync(request: Request, id: number): Promise<void> {
  const logger = request.app.get(DI_KEYS.Logger) as winston.Logger;
  const esp32Connections = esp32ConnectionsFrom(request);
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  const logFailure = (err: unknown) => {
    logger.error("Could not finish removing a deleted subcontroller", {
      "sproot.subcontroller.id": id,
      err,
    });
  };
  const turnOffAndCloseAsync = async () => {
    await removeOutputsAsync(outputList, id);
    await esp32Connections.removeAsync(id).catch(logFailure);
  };

  if (esp32Connections.statusOf(id)?.state === "connected") {
    try {
      await turnOffAndCloseAsync();
    } catch (err) {
      logFailure(err);
      void detachFromTrace(() => retryUntilDoneAsync(turnOffAndCloseAsync, logFailure));
    }
  } else {
    // Without a connection the outputs cannot reach the device, so the delete does not wait for them.
    await esp32Connections.removeAsync(id).catch(logFailure);
    void outputList.regenerateAsync().catch(logFailure);
  }
  void sensorList.regenerateAsync().catch(logFailure);
}

/** Turns off and drops the outputs of a deleted subcontroller. Throws when any of them is still running. */
async function removeOutputsAsync(outputList: OutputList, subcontrollerId: number): Promise<void> {
  await outputList.regenerateAsync();
  const isRunning = Object.values(outputList.outputs).some(
    (output) => output.subcontrollerId === subcontrollerId,
  );
  if (isRunning) {
    throw new Error("The subcontroller still has running outputs");
  }
}

async function retryUntilDoneAsync(
  workAsync: () => Promise<void>,
  logFailure: (err: unknown) => void,
): Promise<void> {
  let delayMs = REMOVAL_RETRY_INITIAL_DELAY_MS;
  let isDone = false;
  while (!isDone) {
    await new Promise<void>((resolve) => setTimeout(resolve, delayMs).unref());
    delayMs = Math.min(delayMs * 2, REMOVAL_RETRY_MAX_DELAY_MS);
    try {
      await workAsync();
      isDone = true;
    } catch (err) {
      logFailure(err);
    }
  }
}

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
): Promise<SuccessResponse<ESP32Adoption> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const { hostName, protocol, name }: ESP32AdoptionRequest = request.body;
  if (protocol !== PROTOCOL_VERSION) {
    return badRequest(request, response, [
      `Unsupported protocol ${protocol}: this Sproot speaks protocol ${PROTOCOL_VERSION}.`,
    ]);
  }

  if (name?.trim() === "") {
    return badRequest(request, response, ["name must not be empty"]);
  }

  const deviceName = hostName.replace(/\.local$/i, "");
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
        name: name ?? deviceName,
        hostName: mdnsHostName,
        type: "ESP32",
        deviceKey: null,
        pendingDeviceKey: key,
        hotspotPassword: null,
        pendingHotspotPassword: apPassword,
      } as Subcontroller);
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
): Promise<SuccessResponse<ESP32ProvisionedResult> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const id = Number(request.params["deviceId"]);
  const { apPassword }: ESP32ProvisionedReport = request.body;

  let device: Subcontroller | undefined;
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
      apPassword,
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

function confirmedResponse(response: Response): SuccessResponse<ESP32ProvisionedResult> {
  return {
    statusCode: 200,
    content: { data: { confirmed: true } },
    ...response.locals["defaultProperties"],
  };
}

function esp32ConnectionsFrom(request: Request): ESP32ConnectionRegistry {
  return request.app.get(DI_KEYS.ESP32Connections) as ESP32ConnectionRegistry;
}
