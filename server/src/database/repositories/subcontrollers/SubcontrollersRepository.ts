import type { ISubcontrollersRepository } from "./ISubcontrollersRepository";
import { Subcontroller } from "../../../subcontrollers/Subcontroller";
import { encrypt, decrypt } from "@sproot/common/utility/Crypto";
import { Knex } from "knex";
import type { SubcontrollerRow } from "../../Rows";
import { getEncryptionKey } from "../../../utils/encryptionKey";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";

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

function toSubcontroller(row: SubcontrollerRow): Subcontroller {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    hostName: row.hostName,
    deviceKey: decryptOrNull(row.deviceKey),
    pendingDeviceKey: decryptOrNull(row.pendingDeviceKey),
    hotspotPassword: decryptOrNull(row.hotspotPassword),
    pendingHotspotPassword: decryptOrNull(row.pendingHotspotPassword),
  };
}

export class SubcontrollersRepository
  extends BaseKnexRepository
  implements ISubcontrollersRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  async getAllAsync(): Promise<Subcontroller[]> {
    const rows = await this.table("subcontrollers").select("*").orderBy("id");
    return rows.map(toSubcontroller);
  }

  async addAsync(subcontroller: Subcontroller): Promise<number> {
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

  async updateAsync(subcontroller: Subcontroller): Promise<number> {
    return this.table("subcontrollers").where("id", subcontroller.id).update({
      name: subcontroller.name,
      type: subcontroller.type,
      hostName: subcontroller.hostName,
    });
  }

  async deleteAsync(id: number): Promise<number> {
    return this.table("subcontrollers").where("id", id).delete();
  }

  async setPendingDeviceKeyAsync(
    id: number,
    pendingDeviceKey: string,
    pendingHotspotPassword: string,
  ): Promise<number> {
    return this.table("subcontrollers")
      .where("id", id)
      .update({
        pendingDeviceKey: encryptOrNull(pendingDeviceKey),
        pendingHotspotPassword: encryptOrNull(pendingHotspotPassword),
      });
  }

  async promotePendingDeviceKeyAsync(id: number, pendingDeviceKey: string): Promise<number> {
    const [row] = await this.table("subcontrollers")
      .where("id", id)
      .select("pendingDeviceKey", "pendingHotspotPassword");
    if (row?.pendingDeviceKey == null || decryptOrNull(row.pendingDeviceKey) !== pendingDeviceKey) {
      return 0;
    }
    return this.table("subcontrollers")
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
    const [row] = await this.table("subcontrollers")
      .where("id", id)
      .select("pendingHotspotPassword");
    if (
      row?.pendingHotspotPassword == null ||
      decryptOrNull(row.pendingHotspotPassword) !== pendingHotspotPassword
    ) {
      return 0;
    }
    return this.table("subcontrollers")
      .where({ id, pendingHotspotPassword: row.pendingHotspotPassword })
      .update({ hotspotPassword: row.pendingHotspotPassword, pendingHotspotPassword: null });
  }
}
