import { DeviceZone } from "../../../device-zones/DeviceZone";
import type { IDeviceZonesRepository } from "./IDeviceZonesRepository";
import { Knex } from "knex";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";

export class DeviceZonesRepository extends BaseKnexRepository implements IDeviceZonesRepository {
  constructor(connection: Knex) {
    super(connection);
  }

  async getAllAsync(): Promise<DeviceZone[]> {
    return this.table("device_zones").select("*");
  }

  async addAsync(name: string): Promise<number> {
    return this.insertAndGetIdAsync("device_zones", { name });
  }

  async updateAsync(deviceZone: DeviceZone): Promise<void> {
    return this.table("device_zones").where("id", deviceZone.id).update({ name: deviceZone.name });
  }

  async deleteAsync(id: number): Promise<number> {
    return this.table("device_zones").where("id", id).delete();
  }
}
