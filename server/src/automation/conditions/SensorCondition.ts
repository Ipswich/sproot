import { ConditionGroupType, ConditionOperator } from "@sproot/common/automation/ConditionTypes";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { SensorList } from "../../sensors/list/SensorList";
import { MISSING_READING_MILLISECONDS } from "@sproot/common/sensors/MissingReading";
import { evaluateNumber } from "./ConditionUtils";
import { ISensorCondition } from "@sproot/common/automation/ISensorCondition";
import type { ISensorConditionsRepository } from "../../database/repositories/automations/conditions/ISensorConditionsRepository";

export class SensorCondition implements ISensorCondition {
  id: number;
  groupType: ConditionGroupType;
  sensorId: number;
  readingType: ReadingType;
  operator: ConditionOperator;
  comparisonValue: number;
  comparisonLookback: number | null;
  #latestViolationAt: number | null = null;
  #latestReadingAt: number | null = null;
  #lastObservedValue: number | null = null;
  #lastObservedAt: Date | null = null;

  constructor(
    id: number,
    groupType: ConditionGroupType,
    sensorId: number,
    readingType: ReadingType,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number | null,
  ) {
    this.id = id;
    this.groupType = groupType;
    this.sensorId = sensorId;
    this.readingType = readingType;
    this.operator = operator;
    this.comparisonValue = comparisonValue;
    this.comparisonLookback = comparisonLookback;
  }

  /** The value the last evaluation compared, or null when there was none to compare. */
  get lastObservedValue(): number | null {
    return this.#lastObservedValue;
  }

  /** When the value the last evaluation compared was read, or null when there was none. */
  get lastObservedAt(): Date | null {
    return this.#lastObservedAt;
  }

  /**
   * A missing reading never meets the condition, and restarts its lookback once it has been missing for
   * longer than the limit, even when the sensor still gives readings of other types. A sensor that has not
   * given a reading yet has the same time to give one, counted from the first evaluation. Until then, a sensor that
   * was replaced counts as still having its last reading.
   */
  evaluate(sensorList: SensorList, now: Date): boolean {
    const sensor = sensorList.sensors[this.sensorId];
    const lastSensorValue = sensor?.lastReading[this.readingType];
    const lastReadingAt = sensor?.lastReadingTime?.getTime();
    if (lastSensorValue != null && lastReadingAt != null) {
      this.#latestReadingAt = lastReadingAt;
    }
    this.#latestReadingAt ??= lastReadingAt ?? now.getTime();
    if (now.getTime() - this.#latestReadingAt > MISSING_READING_MILLISECONDS) {
      this.#lastObservedValue = null;
      this.#lastObservedAt = null;
      this.#latestViolationAt = now.getTime();
      return false;
    }

    const isAwaitingReading = sensor
      ? lastSensorValue == null && sensor.lastReadingTime === null
      : sensorList.isReplacing(this.sensorId);
    if (!isAwaitingReading) {
      this.#lastObservedValue = lastSensorValue ?? null;
      this.#lastObservedAt =
        this.#lastObservedValue == null ? null : (sensor?.lastReadingTime ?? null);
    }
    if (this.#lastObservedValue == null) {
      return false;
    }

    const isSatisfied = evaluateNumber(
      this.#lastObservedValue,
      this.operator,
      this.comparisonValue,
    );
    if (this.comparisonLookback == null || this.comparisonLookback <= 0) {
      return isSatisfied;
    }

    if (!isSatisfied) {
      this.#latestViolationAt = now.getTime();
    }

    this.#expireViolationIfNeeded(now);
    return this.#latestViolationAt == null;
  }

  async initializeLookbackStateAsync(
    repository: ISensorConditionsRepository,
    now: Date,
  ): Promise<void> {
    if (this.comparisonLookback == null || this.comparisonLookback <= 0) {
      this.#latestViolationAt = null;
      return;
    }

    const latestViolation = await repository.getMostRecentViolationAsync(
      this.sensorId,
      this.readingType,
      this.operator,
      this.comparisonValue,
      this.comparisonLookback,
      now,
    );

    this.#latestViolationAt = latestViolation?.getTime() ?? null;
    this.#expireViolationIfNeeded(now);
  }

  #expireViolationIfNeeded(now: Date): void {
    if (
      this.#latestViolationAt == null ||
      this.comparisonLookback == null ||
      this.comparisonLookback <= 0
    ) {
      return;
    }

    if (now.getTime() - this.#latestViolationAt >= this.comparisonLookback * 60000) {
      this.#latestViolationAt = null;
    }
  }
}
