import { ISettingsRepository } from "../database/settings/ISettingsRepository";
import type { SettingsKey } from "../database/settings/SettingsSchema";
import type { IRetentionRepository } from "../database/repositories/retention/IRetentionRepository";
import winston from "winston";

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
  { table: "output_power_5m", type: "continuous_aggregate" },
  { table: "output_power_1h", type: "continuous_aggregate" },
  { table: "output_power_1d", type: "continuous_aggregate" },
];

/** Maps the data retention settings to the TimescaleDB retention policies of their tables. */
export class RetentionService {
  readonly #logger: winston.Logger;
  readonly #settingsRepo: ISettingsRepository;
  readonly #retentionRepo: IRetentionRepository;

  constructor(
    settingsRepo: ISettingsRepository,
    retentionRepo: IRetentionRepository,
    logger: winston.Logger,
  ) {
    this.#logger = logger;
    this.#settingsRepo = settingsRepo;
    this.#retentionRepo = retentionRepo;
  }

  /** Returns whether the setting controls retention policies. */
  isRetentionSetting(settingKey: string): boolean {
    return RETENTION_REGISTRY[settingKey] !== undefined;
  }

  /** Returns whether PostgreSQL can apply the duration as a retention policy. */
  isApplicableDurationAsync(value: string): Promise<boolean> {
    return this.#retentionRepo.isApplicableIntervalAsync(value);
  }

  /**
   * Replaces the policies of the setting's tables with ones for the duration, or removes them when
   * the duration is null or blank. Runs through the given repository, so the caller can make it
   * part of a transaction.
   */
  async replacePoliciesAsync(
    retentionRepo: IRetentionRepository,
    settingKey: string,
    value: string | null,
  ): Promise<void> {
    const targets = RETENTION_REGISTRY[settingKey];
    if (!targets) {
      return;
    }

    const duration = value?.trim() ?? "";
    await retentionRepo.replaceRetentionPoliciesAsync(
      targets.map((target) => target.table),
      duration === "" ? null : duration,
    );
  }

  /**
   * Runs the setting's policies once now, so data past a shortened retention is dropped without
   * waiting for the schedule. A failure is logged and the next table is tried.
   */
  async runPoliciesAsync(settingKey: string): Promise<void> {
    for (const target of RETENTION_REGISTRY[settingKey] ?? []) {
      try {
        const jobId = await this.#retentionRepo.getPolicyJobIdAsync(target.table);
        if (jobId !== null) {
          await this.#retentionRepo.runPolicyJobAsync(jobId);
          this.#logger.info(
            `Retention policy executed immediately for ${target.table} (job ${jobId})`,
          );
        }
      } catch (err) {
        this.#logger.warn("Failed to immediately execute retention policy", {
          "sproot.database.table": target.table,
          err,
        });
      }
    }
  }

  /** Applies the stored value of every retention setting to its tables. Runs at startup. */
  async reconcileAllAsync(): Promise<void> {
    for (const settingKey of Object.keys(RETENTION_REGISTRY)) {
      try {
        const value = await this.#settingsRepo.getAsync(settingKey as SettingsKey);
        await this.replacePoliciesAsync(
          this.#retentionRepo,
          settingKey,
          typeof value === "string" ? value : null,
        );
        await this.runPoliciesAsync(settingKey);
      } catch (err) {
        this.#logger.error("Failed to reconcile retention", {
          "sproot.setting.key": settingKey,
          err,
        });
      }
    }
  }
}

const RETENTION_REGISTRY: Readonly<Record<string, readonly RetentionTarget[] | undefined>> = {
  "sensors.data_retention": SENSOR_TARGETS,
  "outputs.data_retention": OUTPUT_TARGETS,
};
