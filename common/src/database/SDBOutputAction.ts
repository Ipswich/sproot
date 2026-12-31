import { SDBAutomation } from "./SDBAutomation";
import { OutputActionPrecedence } from "../automation/OutputActionPrecedence";
import { OutputCurve } from "../automation/OutputCurve";
import { OutputRange } from "../automation/OutputRange";
import { OutputVariation } from "../automation/OutputVariation";

type SDBOutputAction = {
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
type SDBNamedOutputAction = SDBOutputAction & { automationName: string };

type SDBOutputActionView = SDBAutomation & {
  actionId: string;
  outputId: string;
  value: number | null;
  precedence: OutputActionPrecedence;
};

export type { SDBNamedOutputAction, SDBOutputAction, SDBOutputActionView };
