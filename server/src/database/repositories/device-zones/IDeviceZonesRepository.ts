import { SDBDeviceZone } from "@sproot/common/database/SDBDeviceZone";

export interface IDeviceZonesRepository {
  getAllAsync(): Promise<SDBDeviceZone[]>;
  addAsync(name: string): Promise<number>;
  updateAsync(deviceZone: SDBDeviceZone): Promise<void>;
  /** Returns how many device zones were deleted. */
  deleteAsync(id: number): Promise<number>;
}
