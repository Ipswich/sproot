import { PROTOCOL_VERSION } from "@sproot/common/esp32/Protocol";
import {
  type DeviceIdentity,
  sameHostName,
  type SetupError,
} from "../esp32/runSetup";
import type { WebSerialPort } from "../esp32/SerialLink";

/** A subcontroller Sproot already knows, when setting it up again. */
export interface SetupTarget {
  id: number;
  name: string;
  hostName: string;
}

/** What Select device found on the port it opened. */
export type DeviceRead =
  | { kind: "idle" }
  | { kind: "reading"; notice: string | null }
  | { kind: "read"; port: WebSerialPort; identity: DeviceIdentity }
  /** The port is null when it could not be used. */
  | { kind: "failed"; port: WebSerialPort | null; error: SetupError };

export interface SetupChoices {
  wifiMode: "keep" | "new";
  name: string;
  flash: boolean;
  eraseAll: boolean;
}

/** Works out what can and must be done with the device that was read, given what the user chose. */
export function planSetup(
  deviceRead: DeviceRead,
  choices: SetupChoices,
  firmwareVersion: string | undefined,
  target: SetupTarget | undefined,
) {
  const identity = deviceRead.kind === "read" ? deviceRead.identity : null;
  const port =
    deviceRead.kind === "read" || deviceRead.kind === "failed"
      ? deviceRead.port
      : null;
  /** An empty SSID means none is saved; firmware that does not report it leaves the SSID undefined. */
  const hasNoSavedWifi = identity?.ssid === "";
  /** Setup needs this Sproot's firmware, so a board that never answered or speaks another protocol must be flashed. */
  const needsFlash = port !== null && identity?.protocol !== PROTOCOL_VERSION;
  const isUpToDate =
    identity !== null &&
    !needsFlash &&
    firmwareVersion !== undefined &&
    identity.version === firmwareVersion;
  const isWrongBoard =
    identity !== null &&
    target !== undefined &&
    !sameHostName(identity.hostName, target.hostName);

  return {
    /** The port of a board that can be flashed, which it can be even when it never answered. */
    port,
    hasNoSavedWifi,
    entersWifi:
      choices.wifiMode === "new" || choices.eraseAll || hasNoSavedWifi,
    needsFlash,
    isUpToDate,
    flash: (choices.flash && !isUpToDate) || choices.eraseAll || needsFlash,
    isWrongBoard,
    /** A board with no saved Wi-Fi network has nothing to reset, since it saves its key only alongside a network. */
    canReset: identity !== null && !hasNoSavedWifi,
  };
}
