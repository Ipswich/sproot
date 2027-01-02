import { AutomationOperator } from "./IAutomation";
import { IConditionProperties } from "./conditions/IConditionProperties";

/** One condition's result in an automation evaluation. */
export interface IConditionEvaluation {
  condition: IConditionProperties;
  result: boolean;
  /** The value a sensor or output condition compared, or null when there was none to compare. */
  observedValue: number | null;
  /**
   * When `observedValue` was read, as an ISO string: the reading's time for a sensor, and the
   * evaluation time for an output, whose value is Sproot's own state. Null when `observedValue` is.
   */
  observedAt: string | null;
}

export interface IConditionEvaluations {
  allOf: IConditionEvaluation[];
  anyOf: IConditionEvaluation[];
  oneOf: IConditionEvaluation[];
}

export interface IAutomationEventPayload {
  automationId: number;
  automationName: string;
  operator: AutomationOperator;
  conditions: IConditionEvaluations;
}
