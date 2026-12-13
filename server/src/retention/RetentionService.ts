import { ISettingsRepository } from "../database/settings/ISettingsRepository";
import type { SettingsKey } from "../database/settings/SettingsSchema";
import type { IRetentionRepository } from "../database/repositories/retention/IRetentionRepository";
import { IEventBus } from "../eventbus/IEventBus";
import { Events } from "../eventbus/events/Events";
import winston from "winston";
import { validateDuration } from "../utils/DurationValidation";

interface RetentionTarget {
  table: string;
  type: "hypertable" | "continuous_aggregate";
}

const SENSOR_TARGETS: Readonly<RetentionTarget[]> = [
  { table: "sensor_data", type: "hypertable" },
  { table: "sensor_data_5m", type: "continuous_aggregate" },
  { table: "sensor_data_1h", type: "continuous_aggregate" },
  { table: "sensor_data_1d", type: "continuous_aggregate" },
];

const OUTPUT_TARGETS: Readonly<RetentionTarget[]> = [
  { table: "output_data", type: "hypertable" },
  { table: "output_data_5m", type: "continuous_aggregate" },
  { table: "output_data_1h", type: "continuous_aggregate" },
  { table: "output_data_1d", type: "continuous_aggregate" },
];

export class RetentionService {
  readonly #logger: winston.Logger;
  readonly #settingsRepo: ISettingsRepository;
  readonly #retentionRepo: IRetentionRepository;
  readonly #pendingReconciles = new Map<string, Promise<void>>();
  readonly #unsubscribeSensor: () => void;
  readonly #unsubscribeOutput: () => void;

  constructor(
    settingsRepo: ISettingsRepository,
    retentionRepo: IRetentionRepository,
    eventBus: IEventBus,
    logger: winston.Logger,
  ) {
    this.#logger = logger;
    this.#settingsRepo = settingsRepo;
    this.#retentionRepo = retentionRepo;

    this.#unsubscribeSensor = eventBus.subscribe(Events.SENSOR_RETENTION_UPDATED, (event) =>
      this.reconcileAsync(event.payload.key),
    );

    this.#unsubscribeOutput = eventBus.subscribe(Events.OUTPUT_RETENTION_UPDATED, (event) =>
      this.reconcileAsync(event.payload.key),
    );
  }

  /**
   * Applies the stored value of a retention setting to its tables. Reconciles of the same setting
   * run one at a time, each reading the setting when it starts, so the last stored value wins.
   */
  reconcileAsync(settingKey: string): Promise<void> {
    const targets = RETENTION_REGISTRY[settingKey];
    if (!targets) {
      this.#logger.debug(`No retention targets registered for setting: ${settingKey}`);
      return Promise.resolve();
    }

    const previous = this.#pendingReconciles.get(settingKey) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(() => this.#reconcileTargetsAsync(settingKey, targets));
    this.#pendingReconciles.set(settingKey, next);
    return next;
  }

  async reconcileAllAsync(): Promise<void> {
    const keys = Object.keys(RETENTION_REGISTRY) as string[];
    for (const key of keys) {
      try {
        await this.reconcileAsync(key);
      } catch (err) {
        this.#logger.error(`Failed to reconcile retention for ${key}: ${err}`);
      }
    }
  }

  /** Returns whether a duration can be applied as a retention policy. */
  async isApplicableDurationAsync(value: string): Promise<boolean> {
    return (
      validateDuration(value).valid && (await this.#retentionRepo.isApplicableIntervalAsync(value))
    );
  }

  [Symbol.dispose](): void {
    this.#unsubscribeSensor();
    this.#unsubscribeOutput();
  }

  async #reconcileTargetsAsync(
    settingKey: string,
    targets: readonly RetentionTarget[],
  ): Promise<void> {
    const tableNames = targets.map((target) => target.table);
    const value = await this.#settingsRepo.getAsync(settingKey as SettingsKey);
    const duration = typeof value === "string" ? value.trim() : "";

    if (!duration) {
      await this.#retentionRepo.replaceRetentionPoliciesAsync(tableNames, null);
      return;
    }

    if (!validateDuration(duration).valid) {
      this.#logger.warn(`Invalid retention duration for ${settingKey}: "${duration}". Skipping.`);
      return;
    }

    await this.#retentionRepo.replaceRetentionPoliciesAsync(tableNames, duration);

    for (const tableName of tableNames) {
      try {
        const jobId = await this.#retentionRepo.getPolicyJobIdAsync(tableName);
        if (jobId !== null) {
          await this.#retentionRepo.runPolicyJobAsync(jobId);
          this.#logger.info(
            `Retention policy executed immediately for ${tableName} (job ${jobId})`,
          );
        }
      } catch (err) {
        this.#logger.warn(
          `Failed to immediately execute retention policy for ${tableName}: ${(err as Error).message}`,
        );
      }
    }
  }
}

const RETENTION_REGISTRY: Readonly<Record<string, readonly RetentionTarget[] | undefined>> = {
  "sensors.data_retention": SENSOR_TARGETS,
  "outputs.data_retention": OUTPUT_TARGETS,
};
