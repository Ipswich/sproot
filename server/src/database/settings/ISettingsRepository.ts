import type { SettingsKey, SettingsSchema } from "./SettingsSchema";

export interface ISettingsRepository {
  /** Returns undefined if the key does not exist. */
  getAsync<K extends SettingsKey>(key: K): Promise<SettingsSchema[K] | undefined>;

  /**
   * Returns every known key, with undefined for those that were not requested or are not stored.
   */
  getManyAsync(
    keys: SettingsKey[],
  ): Promise<Record<SettingsKey, SettingsSchema[SettingsKey] | undefined>>;

  /** Returns every known key, with undefined for those that are not stored. */
  getAllAsync(): Promise<Record<SettingsKey, SettingsSchema[SettingsKey] | undefined>>;

  setAsync<K extends SettingsKey>(key: K, value: SettingsSchema[K]): Promise<void>;

  /** Takes any key, not just known ones. */
  existsAsync(key: string): Promise<boolean>;

  /** Takes any key, not just known ones. */
  deleteAsync(key: string): Promise<void>;

  /** Adds the defaults that are missing, and never overwrites an existing value. */
  syncDefaultsAsync(): Promise<void>;
}
