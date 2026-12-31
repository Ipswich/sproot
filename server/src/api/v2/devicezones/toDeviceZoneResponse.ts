import { DeviceZone } from "@sproot/common/api/v2/Schemas";
import { SDBDeviceZone } from "@sproot/common/database/SDBDeviceZone";

export function toDeviceZoneResponse(zone: SDBDeviceZone): DeviceZone {
  return { id: zone.id, name: zone.name };
}
