import {
  type FirmwareManifest,
  isNewerFirmwareVersion,
} from "@sproot/common/esp32/FirmwareUpdate";
import type { ISubcontrollerConnectionStatus } from "@sproot/common/system/ISubcontroller";

/** True when the device is connected and its firmware is older than the published firmware. */
export function isFirmwareUpdateAvailable(
  connection: ISubcontrollerConnectionStatus | undefined,
  manifest: FirmwareManifest | undefined,
): boolean {
  return (
    connection?.online === true &&
    connection.version !== undefined &&
    manifest !== undefined &&
    isNewerFirmwareVersion(manifest.version, connection.version)
  );
}
