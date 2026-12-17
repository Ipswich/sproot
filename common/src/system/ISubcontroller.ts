import type { ConnectionStatus } from "../esp32/ConnectionStatus";

export interface ISubcontroller {
  id: number;
  name: string;
  hostName: string;
}

/** The reply of `GET /api/v2/subcontrollers/{deviceId}/connection-status`. */
export interface ISubcontrollerConnectionStatus {
  online: boolean;
  version?: string;
  /** Absent for a subcontroller Sproot does not connect to. */
  status?: ConnectionStatus;
}

/** The body of `POST /api/v2/subcontrollers/esp32/adopt`: the device's `identify` result and an optional name. */
export interface IESP32AdoptionRequest {
  hostName: string;
  version: string;
  protocol: number;
  name?: string;
}

/** The settings to write to an ESP32 with the serial `provision` command. */
export interface IESP32Adoption {
  id: number;
  /** The device key as 64 hex characters. */
  key: string;
  apPassword: string;
}

/** The reply of `GET /api/v2/subcontrollers/{deviceId}/hotspot-password`. */
export interface ISubcontrollerHotspotPassword {
  /** Null before the device is adopted. */
  hotspotPassword: string | null;
}
