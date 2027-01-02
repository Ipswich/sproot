import { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";
import { OutputCurve } from "@sproot/common/automation/OutputCurve";
import { OutputRange } from "@sproot/common/automation/OutputRange";
import { OutputVariation } from "@sproot/common/automation/OutputVariation";

export type OutputActionConfiguration = {
  id: number;
  outputId: number;
  automationId: number;
  /** The fixed value, or null when the action follows a curve. */
  value: number | null;
  curve?: OutputCurve | null;
  /** Random changes to the value or curve, or null for none. */
  variation?: OutputVariation | null;
  /** Limits on the value or curve after its variation, or null for none. */
  range?: OutputRange | null;
  precedence: OutputActionPrecedence;
  automationName?: string;
};

/** An output action as it is read from the database, together with the name of its automation. */
export type NamedOutputActionConfiguration = OutputActionConfiguration & { automationName: string };
