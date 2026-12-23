import { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";
import { evaluateOutputCurve, OutputCurve } from "@sproot/common/automation/OutputCurve";

/**
 * Maps an automation to an output and the value to set, which is either fixed or follows a curve.
 */
export class OutputAction {
  id: number;
  automationId: number;
  outputId: number;
  value: number | null;
  curve: OutputCurve | null;
  precedence: OutputActionPrecedence;
  automationName: string | undefined;

  constructor(data: {
    id: number;
    automationId: number;
    outputId: number;
    value: number | null;
    curve?: OutputCurve | null;
    precedence: OutputActionPrecedence;
    automationName?: string;
  }) {
    this.id = data.id;
    this.automationId = data.automationId;
    this.outputId = data.outputId;
    this.value = data.value;
    this.curve = data.curve ?? null;
    this.precedence = data.precedence;
    this.automationName = data.automationName;
  }

  /** The value this action asks for at `now`. */
  valueAt(now: Date): number {
    return this.curve != null ? evaluateOutputCurve(this.curve, now) : (this.value ?? 0);
  }
}
