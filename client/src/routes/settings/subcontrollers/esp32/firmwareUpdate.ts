import { isNewerFirmwareVersion } from "@sproot/common/esp32/FirmwareUpdate";
import type {
  FirmwareManifest,
  SubcontrollerConnectionStatus,
} from "@sproot/common/api/v2/Schemas";

/** True when the device is connected and its firmware is older than the published firmware. */
export function isFirmwareUpdateAvailable(
  connection: SubcontrollerConnectionStatus | undefined,
  manifest: FirmwareManifest | undefined,
): boolean {
  return (
    connection?.online === true &&
    connection.version !== undefined &&
    manifest !== undefined &&
    isNewerFirmwareVersion(manifest.version, connection.version)
  );
}
