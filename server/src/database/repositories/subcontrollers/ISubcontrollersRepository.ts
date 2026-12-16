import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";

export interface ISubcontrollersRepository {
  getAllAsync(): Promise<SDBSubcontroller[]>;
  addAsync(subcontroller: SDBSubcontroller): Promise<number>;
  /** Updates the name, type and host name. Keys and the hotspot password have their own methods. */
  updateAsync(subcontroller: SDBSubcontroller): Promise<number>;
  deleteAsync(id: number): Promise<number>;
  /** Sets the key awaiting its first handshake and the hotspot password. Returns the rows updated. */
  setPendingDeviceKeyAsync(
    id: number,
    pendingDeviceKey: string,
    hotspotPassword: string,
  ): Promise<number>;
  /**
   * Makes the pending key the device key, if the pending key is still `pendingDeviceKey`. Returns the rows
   * updated, which is 0 when another adoption replaced the pending key first.
   */
  promotePendingDeviceKeyAsync(id: number, pendingDeviceKey: string): Promise<number>;
}
