import { ConditionGroupType, ConditionOperator } from "@sproot/common/automation/ConditionTypes";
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
  #latestViolationAt: number | null = null;
  #lastObservedValue: number | null = null;
  #lastObservedAt: Date | null = null;

  constructor(
    id: number,
    groupType: ConditionGroupType,
    outputId: number,
    operator: ConditionOperator,
    comparisonValue: number,
    comparisonLookback: number | null,
  ) {
    this.id = id;
    this.groupType = groupType;
    this.outputId = outputId;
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

  /** An output that is being replaced counts as still having its last value. */
  evaluate(outputList: OutputList, now: Date): boolean {
    const output = outputList.outputs[this.outputId];
    if (output || !outputList.isReplacing(this.outputId)) {
      this.#lastObservedValue = output?.value ?? null;
      this.#lastObservedAt = this.#lastObservedValue == null ? null : now;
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
    repository: IOutputConditionsRepository,
    now: Date,
  ): Promise<void> {
    if (this.comparisonLookback == null || this.comparisonLookback <= 0) {
      this.#latestViolationAt = null;
      return;
    }

    const latestViolation = await repository.getMostRecentViolationAsync(
      this.outputId,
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
