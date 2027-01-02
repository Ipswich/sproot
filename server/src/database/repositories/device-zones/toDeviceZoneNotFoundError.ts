import { isForeignKeyViolation } from "../utils/isForeignKeyViolation";
import { DeviceZoneNotFoundError } from "./IDeviceZonesRepository";

const DEVICE_ZONE_CONSTRAINTS = ["sensors_devicezoneid_foreign", "outputs_devicezoneid_foreign"];

/** Returns a `DeviceZoneNotFoundError` when the database refused the device zone, and any other error unchanged. */
export function toDeviceZoneNotFoundError(
  error: unknown,
  deviceZoneId: number | null | undefined,
): unknown {
  return deviceZoneId != null && isForeignKeyViolation(error, DEVICE_ZONE_CONSTRAINTS)
    ? new DeviceZoneNotFoundError(deviceZoneId)
    : error;
}
