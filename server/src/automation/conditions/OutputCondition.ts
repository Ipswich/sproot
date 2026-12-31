import {
  ConditionGroupType,
  ConditionOperator,
  OutputConditionMetric,
} from "@sproot/common/automation/ConditionTypes";
import { MISSING_READING_MILLISECONDS } from "@sproot/common/sensors/MissingReading";
import { OutputList } from "../../outputs/list/OutputList";
import { evaluateNumber } from "./ConditionUtils";
import { IOutputCondition } from "@sproot/common/automation/IOutputCondition";
import type { IOutputConditionsRepository } from "../../database/repositories/automations/conditions/IOutputConditionsRepository";

export class OutputCondition implements IOutputCondition {
  id: number;
  groupType: ConditionGroupType;
  outputId: number;
  operator: ConditionOperator;
  comparisonValue: number;
  comparisonLookback: number | null;
  metric: OutputConditionMetric;
  #latestViolationAt: number | null = null;
  /** When the latest power reading was taken, or without any reading yet, when one was first asked for. */
  #latestReadingAt: number | null = null;
  #lastObservedValue: number | null = null;
  #lastObservedAt: Date | null = null;
  #hasLookbackState = false;

  constructor(
    id: number,
    groupType: ConditionGroupType,
    outputId: number,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number | null,
    metric: OutputConditionMetric = "value",
  ) {
    this.id = id;
    this.groupType = groupType;
    this.outputId = outputId;
    this.operator = operator;
    this.comparisonValue = comparisonValue;
    this.comparisonLookback = comparisonLookback;
    this.metric = metric;
  }

  /** The value the last evaluation compared, or null when there was none to compare. */
  get lastObservedValue(): number | null {
    return this.#lastObservedValue;
  }

  /** When the value the last evaluation compared was read, or null when there was none. */
  get lastObservedAt(): Date | null {
    return this.#lastObservedAt;
  }

  evaluate(outputList: OutputList, now: Date): boolean {
    return this.metric === "watts"
      ? this.#evaluatePower(outputList, now)
      : this.#evaluateLevel(outputList, now);
  }

  /** An output that is being replaced counts as still having its last value. */
  #evaluateLevel(outputList: OutputList, now: Date): boolean {
    const output = outputList.outputs[this.outputId];
    if (output || !outputList.isReplacing(this.outputId)) {
      this.#lastObservedValue = output?.value ?? null;
      this.#lastObservedAt = this.#lastObservedValue == null ? null : now;
    }
    return this.#lastObservedValue != null && this.#compare(this.#lastObservedValue, now);
  }

  /**
   * A missing reading never meets the condition, and restarts its lookback. So does an output that was
   * switched on or off or replaced, until its next reading. The last reading stays observed meanwhile, so
   * that a switch does not count as missing data.
   */
  #evaluatePower(outputList: OutputList, now: Date): boolean {
    const output = outputList.outputs[this.outputId];
    const reading = output?.latestWatts ?? null;
    if (reading) {
      this.#lastObservedValue = reading.watts;
      this.#lastObservedAt = reading.readAt;
      this.#latestReadingAt = reading.readAt.getTime();
    }
    this.#latestReadingAt ??= now.getTime();

    const isMissing =
      now.getTime() - this.#latestReadingAt > MISSING_READING_MILLISECONDS ||
      (!output && !outputList.isReplacing(this.outputId));
    if (isMissing) {
      this.#lastObservedValue = null;
      this.#lastObservedAt = null;
    }
    if (reading?.isSettled && !isMissing) {
      return this.#compare(reading.watts, now);
    }

    const isFirstReadingPending = !isMissing && this.#lastObservedValue == null;
    if (!isFirstReadingPending) {
      this.#latestViolationAt = now.getTime();
    }
    return false;
  }

  #compare(value: number, now: Date): boolean {
    const isSatisfied = evaluateNumber(value, this.operator, this.comparisonValue);
    if (this.comparisonLookback == null || this.comparisonLookback <= 0) {
      return isSatisfied;
    }

    if (!isSatisfied) {
      this.#latestViolationAt = now.getTime();
    }

    this.#expireViolationIfNeeded(now);
    return this.#latestViolationAt == null;
  }

  /** Continues with the lookback of the condition that this one replaces, unless they compare something else. */
  continueFrom(previous: OutputCondition): void {
    if (
      this.outputId !== previous.outputId ||
      this.metric !== previous.metric ||
      this.operator !== previous.operator ||
      this.comparisonValue !== previous.comparisonValue ||
      this.comparisonLookback !== previous.comparisonLookback
    ) {
      return;
    }
    this.#latestViolationAt = previous.#latestViolationAt;
    this.#latestReadingAt = previous.#latestReadingAt;
    this.#lastObservedValue = previous.#lastObservedValue;
    this.#lastObservedAt = previous.#lastObservedAt;
    this.#hasLookbackState = true;
  }

  /** Reads the lookback state from the history. Does nothing after `continueFrom` has set it. */
  async initializeLookbackStateAsync(
    repository: IOutputConditionsRepository,
    now: Date,
  ): Promise<void> {
    if (this.#hasLookbackState) {
      return;
    }
    if (this.comparisonLookback == null || this.comparisonLookback <= 0) {
      this.#latestViolationAt = null;
      return;
    }

    const latestViolation = await repository.getMostRecentViolationAsync(
      this.outputId,
      this.metric,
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
