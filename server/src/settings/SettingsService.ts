import { AnySprootEvent, createEvent, IEventBus } from "../eventbus/IEventBus";
import { Events } from "../eventbus/events/Events";
import { ISettingsRepository } from "../database/settings/ISettingsRepository";
import {
  SETTINGS,
  type SettingsKey,
  type SettingsSchema,
} from "../database/settings/SettingsSchema";
import type { ISprootDB } from "../database/ISprootDB";
import { RetentionService } from "../retention/RetentionService";

/** Reads and writes settings, applying the ones that control retention policies as they are saved. */
export class SettingsService {
  readonly #sprootDB: Pick<ISprootDB, "settings" | "runInTransactionAsync">;
  readonly #settingsRepo: ISettingsRepository;
  readonly #retentionService: RetentionService;
  readonly #eventBus: IEventBus;
  #pendingUpdate: Promise<void> = Promise.resolve();

  constructor(
    sprootDB: Pick<ISprootDB, "settings" | "runInTransactionAsync">,
    retentionService: RetentionService,
    eventBus: IEventBus,
  ) {
    this.#sprootDB = sprootDB;
    this.#settingsRepo = sprootDB.settings;
    this.#retentionService = retentionService;
    this.#eventBus = eventBus;
  }

  getAllAsync(): Promise<Record<SettingsKey, SettingsSchema[SettingsKey] | undefined>> {
    return this.#settingsRepo.getAllAsync();
  }

  getAsync<K extends SettingsKey>(key: K): Promise<SettingsSchema[K] | undefined> {
    return this.#settingsRepo.getAsync(key);
  }

  getManyAsync(
    keys: SettingsKey[],
  ): Promise<Record<SettingsKey, SettingsSchema[SettingsKey] | undefined>> {
    return this.#settingsRepo.getManyAsync(keys);
  }

  /**
   * Saves the values and replaces the retention policies they control in one transaction, so
   * either all of it is stored or none of it is. Updates run one at a time, in the order they were
   * requested.
   */
  updateAsync(updates: Partial<SettingsSchema>): Promise<void> {
    const next = this.#pendingUpdate.catch(() => undefined).then(() => this.#updateAsync(updates));
    this.#pendingUpdate = next;
    return next;
  }

  async #updateAsync(updates: Partial<SettingsSchema>): Promise<void> {
    const entries = Object.entries(updates) as [SettingsKey, SettingsSchema[SettingsKey]][];

    await this.#sprootDB.runInTransactionAsync(async (transaction) => {
      for (const [key, value] of entries) {
        if (this.#retentionService.isRetentionSetting(key)) {
          await this.#retentionService.replacePoliciesAsync(
            transaction.retention,
            key,
            value as string | null,
          );
        }
        await transaction.settings.setAsync(key, value);
      }
    });

    for (const [key, value] of entries) {
      if (this.#retentionService.isRetentionSetting(key)) {
        await this.#retentionService.runPoliciesAsync(key);
      }
      const event = this.#createUpdatedEvent(key, value);
      if (event) {
        await this.#eventBus.publishAsync(event);
      }
    }
  }

  #createUpdatedEvent(
    key: SettingsKey,
    value: SettingsSchema[SettingsKey],
  ): AnySprootEvent | undefined {
    switch (key) {
      case SETTINGS.system.backup_retention:
        return createEvent(Events.BACKUP_RETENTION_UPDATED, {
          key,
          value: value as SettingsSchema[typeof SETTINGS.system.backup_retention],
        });
      case SETTINGS.system.log_debug:
        return createEvent(Events.SYSTEM_LOG_DEBUG_UPDATED, {
          key,
          value: value as SettingsSchema[typeof SETTINGS.system.log_debug],
        });
      case SETTINGS.system.latitude:
        return createEvent(Events.SYSTEM_LATITUDE_UPDATED, {
          key,
          value: value as SettingsSchema[typeof SETTINGS.system.latitude],
        });
      case SETTINGS.system.longitude:
        return createEvent(Events.SYSTEM_LONGITUDE_UPDATED, {
          key,
          value: value as SettingsSchema[typeof SETTINGS.system.longitude],
        });
      case SETTINGS.notifications.stale_after:
        return createEvent(Events.NOTIFICATIONS_STALE_AFTER_UPDATED, {
          key,
          value: value as SettingsSchema[typeof SETTINGS.notifications.stale_after],
        });
      default:
        return undefined;
    }
  }

  existsAsync(key: string): Promise<boolean> {
    return this.#settingsRepo.existsAsync(key);
  }

  deleteAsync(key: string): Promise<void> {
    return this.#settingsRepo.deleteAsync(key);
  }

  syncDefaultsAsync(): Promise<void> {
    return this.#settingsRepo.syncDefaultsAsync();
  }
}
