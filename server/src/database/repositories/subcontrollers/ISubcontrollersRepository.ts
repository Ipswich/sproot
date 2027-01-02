import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";

/** Thrown when a sensor or output is saved with a subcontroller that does not exist. */
export class SubcontrollerNotFoundError extends Error {
  constructor(subcontrollerId: number) {
    super(`Subcontroller with ID ${subcontrollerId} not found.`);
  }
}

export interface ISubcontrollersRepository {
  getAllAsync(): Promise<SDBSubcontroller[]>;
  addAsync(subcontroller: SDBSubcontroller): Promise<number>;
  /** Updates the name, type and host name. Keys and the hotspot password have their own methods. */
  updateAsync(subcontroller: SDBSubcontroller): Promise<number>;
  deleteAsync(id: number): Promise<number>;
  /**
   * Sets the key awaiting its first handshake and the hotspot password sent with it, leaving the current ones in
   * place. Returns the rows updated.
   */
  setPendingDeviceKeyAsync(
    id: number,
    pendingDeviceKey: string,
    pendingHotspotPassword: string,
  ): Promise<number>;
  /**
   * Makes the pending key the device key, and a pending hotspot password the hotspot password, if the pending key is
   * still `pendingDeviceKey`. Returns the rows updated, which is 0 when another adoption replaced the pending key
   * first.
   */
  promotePendingDeviceKeyAsync(id: number, pendingDeviceKey: string): Promise<number>;
  /**
   * Makes the pending hotspot password the hotspot password, if it is still `pendingHotspotPassword`. Returns the rows
   * updated, which is 0 when another adoption replaced it first or it was already confirmed.
   */
  confirmPendingHotspotPasswordAsync(id: number, pendingHotspotPassword: string): Promise<number>;
}
