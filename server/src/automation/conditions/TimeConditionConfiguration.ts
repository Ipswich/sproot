import { ConditionGroupType } from "./ConditionTypes";
import { TimeConditionPhaseAnchorType } from "./ITimeCondition";

export type TimeConditionConfiguration = {
  id: number;
  automationId: number;
  groupType: ConditionGroupType;
  startTime: string | null;
  startOffsetSeconds?: number | null;
  endTime: string | null;
  endOffsetSeconds?: number | null;
  repeatInterval: number | null;
  repeatDuration: number | null;
  phaseAnchorType: TimeConditionPhaseAnchorType | null;
  phaseAnchorValue: string | null;
};
