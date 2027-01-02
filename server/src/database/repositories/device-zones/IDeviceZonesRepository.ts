import { SDBDeviceZone } from "@sproot/common/database/SDBDeviceZone";

/** Thrown when a sensor or output is saved with a device zone that does not exist. */
export class DeviceZoneNotFoundError extends Error {
  constructor(deviceZoneId: number) {
    super(`Device zone with ID ${deviceZoneId} not found.`);
  }
}

export interface IDeviceZonesRepository {
  getAllAsync(): Promise<SDBDeviceZone[]>;
  addAsync(name: string): Promise<number>;
  updateAsync(deviceZone: SDBDeviceZone): Promise<void>;
  /** Returns how many device zones were deleted. */
  deleteAsync(id: number): Promise<number>;
}
