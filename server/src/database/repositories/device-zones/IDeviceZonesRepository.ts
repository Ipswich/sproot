import { DeviceZone } from "../../../device-zones/DeviceZone";

/** Thrown when a sensor or output is saved with a device zone that does not exist. */
export class DeviceZoneNotFoundError extends Error {
  constructor(deviceZoneId: number) {
    super(`Device zone with ID ${deviceZoneId} not found.`);
  }
}

export interface IDeviceZonesRepository {
  getAllAsync(): Promise<DeviceZone[]>;
  addAsync(name: string): Promise<number>;
  updateAsync(deviceZone: DeviceZone): Promise<void>;
  /** Returns how many device zones were deleted. */
  deleteAsync(id: number): Promise<number>;
}
