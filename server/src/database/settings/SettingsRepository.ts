import type { ISettingsRepository } from "./ISettingsRepository";
import { decrypt, encrypt } from "@sproot/common/utility/Crypto";
import type { SettingsKey, SettingsSchema } from "./SettingsSchema";
import { SECRET_SETTINGS, SETTINGS } from "./SettingsSchema";
import { DEFAULTS } from "./SettingsDefaults";
import { BaseKnexRepository } from "../repositories/utils/BaseKnexRepository";
import { Knex } from "knex";
import { getEncryptionKey } from "../../utils/encryptionKey";

interface SettingsRow {
  key: string;
  value: unknown;
}

export class SettingsRepository extends BaseKnexRepository implements ISettingsRepository {
  constructor(connection: Knex) {
    super(connection);
  }

  /** Decrypts a secret setting's stored value, or returns null when it cannot be decrypted. */
  private decodeValue(key: string, value: unknown): unknown {
    if (!SECRET_SETTINGS.has(key) || typeof value !== "string") {
      return value;
    }
    try {
      return decrypt(value, getEncryptionKey());
    } catch {
      return null;
    }
  }

  private encodeValue(value: unknown, key?: string): unknown {
    if (key != null && SECRET_SETTINGS.has(key) && typeof value === "string") {
      return JSON.stringify(encrypt(value, getEncryptionKey()));
    }
    if (value !== null) {
      return typeof value === "string" ? JSON.stringify(value) : value;
    }

    return typeof this.connection.raw === "function"
      ? this.connection.raw("'null'::jsonb")
      : JSON.stringify(null);
  }

  async getAsync<K extends SettingsKey>(key: K): Promise<SettingsSchema[K] | undefined> {
    const result = await this.connection<SettingsRow[]>("settings")
      .select("key", "value")
      .where("key", key)
      .first();

    if (!result) {
      return undefined;
    }

    return this.decodeValue(key, result.value) as SettingsSchema[K];
  }

  async getManyAsync(
    keys: SettingsKey[],
  ): Promise<Record<SettingsKey, SettingsSchema[SettingsKey] | undefined>> {
    const result = await this.connection<SettingsRow[]>("settings")
      .select("key", "value")
      .whereIn("key", keys);

    const map = this.emptySettingsMap();
    for (const row of result) {
      const key = row.key as SettingsKey;
      if (key in map) {
        map[key] = this.decodeValue(key, row.value) as SettingsSchema[SettingsKey];
      }
    }

    return map;
  }

  async getAllAsync(): Promise<Record<SettingsKey, SettingsSchema[SettingsKey] | undefined>> {
    const result = await this.connection<SettingsRow[]>("settings").select("key", "value");

    const map = this.emptySettingsMap();
    for (const row of result) {
      const key = row.key as SettingsKey;
      if (key in map) {
        map[key] = this.decodeValue(key, row.value) as SettingsSchema[SettingsKey];
      }
    }

    return map;
  }

  async setAsync<K extends SettingsKey>(key: K, value: SettingsSchema[K]): Promise<void> {
    await this.connection("settings")
      .insert({ key, value: this.encodeValue(value, key) })
      .onConflict("key")
      .merge();
  }

  async existsAsync(key: string): Promise<boolean> {
    const result = await this.connection("settings").where("key", key).count("* as count").first();

    const count = result?.["count"];
    if (typeof count === "number") return count > 0;
    return Number(count ?? 0) > 0;
  }

  async deleteAsync(key: string): Promise<void> {
    await this.connection("settings").where("key", key).del();
  }

  async syncDefaultsAsync(): Promise<void> {
    const existingKeys = new Set<string>();
    for (const def of DEFAULTS) {
      if (await this.existsAsync(def.key)) {
        existingKeys.add(def.key);
      }
    }

    const keysToInsert = DEFAULTS.filter((def) => !existingKeys.has(def.key));

    if (keysToInsert.length === 0) {
      return;
    }

    const rows = keysToInsert.map((def) => ({
      key: def.key,
      value: this.encodeValue(def.value, def.key),
    }));

    await this.connection("settings").insert(rows).onConflict("key").merge();
  }

  private emptySettingsMap(): Record<SettingsKey, SettingsSchema[SettingsKey] | undefined> {
    const map = {} as Record<SettingsKey, SettingsSchema[SettingsKey] | undefined>;
    const keys: SettingsKey[] = [];
    for (const section of Object.values(SETTINGS)) {
      for (const key of Object.values(section) as string[]) {
        keys.push(key as SettingsKey);
      }
    }
    for (const key of keys) {
      map[key] = undefined;
    }
    return map;
  }
}
