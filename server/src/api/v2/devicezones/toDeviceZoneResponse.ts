import { DeviceZone as DeviceZoneResponse } from "@sproot/common/api/v2/Schemas";
import { DeviceZone } from "../../../device-zones/DeviceZone";

export function toDeviceZoneResponse(zone: DeviceZone): DeviceZoneResponse {
  return { id: zone.id, name: zone.name };
}
