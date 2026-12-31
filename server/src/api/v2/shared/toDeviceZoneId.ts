import { DeviceZoneIdInput } from "@sproot/common/api/v2/Schemas";

/** Reads a device zone's id, which can be sent as a number or as text. A missing, null or empty one means no zone. */
export function toDeviceZoneId(value: DeviceZoneIdInput | undefined): number | null {
  return value === undefined || value === null || value === "" ? null : Number(value);
}
