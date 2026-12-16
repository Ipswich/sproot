import type { ISubcontrollersRepository } from "./ISubcontrollersRepository";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { encrypt, decrypt } from "@sproot/common/utility/Crypto";
import { Knex } from "knex";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";

const SECRET_COLUMNS = ["deviceKey", "pendingDeviceKey", "hotspotPassword"] as const;

function secret(): string {
  return process.env["JWT_SECRET"]!;
}

function encryptOrNull(value: string | null | undefined): string | null {
  return value == null ? null : encrypt(value, secret());
}

function decryptOrNull(value: string | null | undefined): string | null {
  return value == null ? null : decrypt(value, secret());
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
    hotspotPassword: string,
  ): Promise<number> {
    return this.connection("subcontrollers")
      .where("id", id)
      .update({
        pendingDeviceKey: encryptOrNull(pendingDeviceKey),
        hotspotPassword: encryptOrNull(hotspotPassword),
      });
  }

  async promotePendingDeviceKeyAsync(id: number, pendingDeviceKey: string): Promise<number> {
    const [row] = await this.connection("subcontrollers")
      .where("id", id)
      .select("pendingDeviceKey");
    if (
      row?.pendingDeviceKey == null ||
      decrypt(row.pendingDeviceKey, secret()) !== pendingDeviceKey
    ) {
      return 0;
    }
    return this.connection("subcontrollers")
      .where({ id, pendingDeviceKey: row.pendingDeviceKey })
      .update({ deviceKey: row.pendingDeviceKey, pendingDeviceKey: null });
  }
}
