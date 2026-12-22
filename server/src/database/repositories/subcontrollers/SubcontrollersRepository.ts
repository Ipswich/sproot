import type { ISubcontrollersRepository } from "./ISubcontrollersRepository";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { encrypt, decrypt } from "@sproot/common/utility/Crypto";
import { Knex } from "knex";
import { getEncryptionKey } from "../../../utils/encryptionKey";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";

const SECRET_COLUMNS = [
  "deviceKey",
  "pendingDeviceKey",
  "hotspotPassword",
  "pendingHotspotPassword",
] as const;

function encryptOrNull(value: string | null | undefined): string | null {
  return value == null ? null : encrypt(value, getEncryptionKey());
}

/** Decrypts a stored secret, or returns null when there is none or it cannot be decrypted. */
function decryptOrNull(value: string | null | undefined): string | null {
  if (value == null) {
    return null;
  }
  try {
    return decrypt(value, getEncryptionKey());
  } catch {
    return null;
  }
}

export class SubcontrollersRepository
  extends BaseKnexRepository
  implements ISubcontrollersRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  async getAllAsync(): Promise<SDBSubcontroller[]> {
    const result: SDBSubcontroller[] = await this.connection("subcontrollers")
      .select("*")
      .orderBy("id");
    for (const device of result) {
      for (const column of SECRET_COLUMNS) {
        device[column] = decryptOrNull(device[column]);
      }
    }
    return result;
  }

  async addAsync(subcontroller: SDBSubcontroller): Promise<number> {
    return this.insertAndGetIdAsync("subcontrollers", {
      name: subcontroller.name,
      type: subcontroller.type,
      hostName: subcontroller.hostName,
      deviceKey: encryptOrNull(subcontroller.deviceKey),
      pendingDeviceKey: encryptOrNull(subcontroller.pendingDeviceKey),
      hotspotPassword: encryptOrNull(subcontroller.hotspotPassword),
      pendingHotspotPassword: encryptOrNull(subcontroller.pendingHotspotPassword),
    });
  }

  async updateAsync(subcontroller: SDBSubcontroller): Promise<number> {
    return this.connection("subcontrollers").where("id", subcontroller.id).update({
      name: subcontroller.name,
      type: subcontroller.type,
      hostName: subcontroller.hostName,
    });
  }

  async deleteAsync(id: number): Promise<number> {
    return this.connection("subcontrollers").where("id", id).delete();
  }

  async setPendingDeviceKeyAsync(
    id: number,
    pendingDeviceKey: string,
    pendingHotspotPassword: string,
  ): Promise<number> {
    return this.connection("subcontrollers")
      .where("id", id)
      .update({
        pendingDeviceKey: encryptOrNull(pendingDeviceKey),
        pendingHotspotPassword: encryptOrNull(pendingHotspotPassword),
      });
  }

  async promotePendingDeviceKeyAsync(id: number, pendingDeviceKey: string): Promise<number> {
    const [row] = await this.connection("subcontrollers")
      .where("id", id)
      .select("pendingDeviceKey", "pendingHotspotPassword");
    if (row?.pendingDeviceKey == null || decryptOrNull(row.pendingDeviceKey) !== pendingDeviceKey) {
      return 0;
    }
    return this.connection("subcontrollers")
      .where({ id, pendingDeviceKey: row.pendingDeviceKey })
      .update({
        deviceKey: row.pendingDeviceKey,
        pendingDeviceKey: null,
        ...(row.pendingHotspotPassword == null
          ? {}
          : { hotspotPassword: row.pendingHotspotPassword, pendingHotspotPassword: null }),
      });
  }

  async confirmPendingHotspotPasswordAsync(
    id: number,
    pendingHotspotPassword: string,
  ): Promise<number> {
    const [row] = await this.connection("subcontrollers")
      .where("id", id)
      .select("pendingHotspotPassword");
    if (
      row?.pendingHotspotPassword == null ||
      decryptOrNull(row.pendingHotspotPassword) !== pendingHotspotPassword
    ) {
      return 0;
    }
    return this.connection("subcontrollers")
      .where({ id, pendingHotspotPassword: row.pendingHotspotPassword })
      .update({ hotspotPassword: row.pendingHotspotPassword, pendingHotspotPassword: null });
  }
}
