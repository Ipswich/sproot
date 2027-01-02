import { DeviceZoneNotFoundError } from "./IDeviceZonesRepository";

const FOREIGN_KEY_VIOLATION_ERROR_CODE = "23503";
const DEVICE_ZONE_CONSTRAINTS = ["sensors_devicezoneid_foreign", "outputs_devicezoneid_foreign"];

/** Returns a `DeviceZoneNotFoundError` when the database refused the device zone, and any other error unchanged. */
export function toDeviceZoneNotFoundError(
  error: unknown,
  deviceZoneId: number | null | undefined,
): unknown {
  const { code, constraint } = error as { code?: string; constraint?: string };
  const isMissing =
    code === FOREIGN_KEY_VIOLATION_ERROR_CODE &&
    constraint !== undefined &&
    DEVICE_ZONE_CONSTRAINTS.includes(constraint);
  return isMissing && deviceZoneId != null ? new DeviceZoneNotFoundError(deviceZoneId) : error;
}
