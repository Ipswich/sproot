import { MAX_FIRMWARE_BYTES } from "./ProtocolValidation";

/**
 * The state of a firmware update over the network.
 *
 * - `idle`: no update has run since Sproot connected to the device
 * - `updating`: the device accepted the `update` op and is downloading and flashing the firmware
 * - `succeeded`: the device installed the firmware and is restarting, or has restarted on it
 * - `failed`: the device refused the image, or stopped reporting progress
 */
export const FIRMWARE_UPDATE_STATES = ["idle", "updating", "succeeded", "failed"] as const;
export type FirmwareUpdateState = (typeof FIRMWARE_UPDATE_STATES)[number];

export interface FirmwareUpdateStatus {
  state: FirmwareUpdateState;
  /** The firmware version being installed. */
  version?: string;
  /** Bytes downloaded so far, from the device's `updateProgress` events. */
  received?: number;
  size?: number;
  /** The device's `updateFinished` message, or why Sproot gave up on the update. */
  message?: string;
  /** When the update entered this state, as an ISO 8601 time. */
  since: string;
}

/** The published firmware's `manifest.json`. `path` is the binary's path on this server. */
export interface FirmwareManifest {
  version: string;
  path: string;
  size: number;
  sha256: string;
}

export type ParsedFirmwareManifest =
  { valid: true; manifest: FirmwareManifest } | { valid: false; message: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Checks a manifest has everything an `update` op needs. */
export function parseFirmwareManifest(value: unknown): ParsedFirmwareManifest {
  if (!isObject(value)) {
    return { valid: false, message: "the manifest is not a JSON object" };
  }
  const { version, path, size, sha256 } = value;
  if (typeof version !== "string" || parseFirmwareVersion(version) == null) {
    return { valid: false, message: "version must look like v1.2.3" };
  }
  if (typeof path !== "string" || !/^\/\S*$/.test(path)) {
    return { valid: false, message: "path must start with / and contain no spaces" };
  }
  if (!Number.isInteger(size) || (size as number) < 1 || (size as number) > MAX_FIRMWARE_BYTES) {
    return { valid: false, message: `size must be an integer from 1 to ${MAX_FIRMWARE_BYTES}` };
  }
  if (typeof sha256 !== "string" || !/^[0-9a-fA-F]{64}$/.test(sha256)) {
    return { valid: false, message: "sha256 must be 64 hex characters" };
  }
  return { valid: true, manifest: { version, path, size: size as number, sha256 } };
}

/** Parses "v1.2.3" or "1.2.3" into its three numbers, or returns null. */
export function parseFirmwareVersion(version: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/i.exec(version.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** True when `candidate` is a higher version than `current`. False when either does not parse. */
export function isNewerFirmwareVersion(candidate: string, current: string): boolean {
  const a = parseFirmwareVersion(candidate);
  const b = parseFirmwareVersion(current);
  if (!a || !b) {
    return false;
  }
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) {
      return a[i]! > b[i]!;
    }
  }
  return false;
}
