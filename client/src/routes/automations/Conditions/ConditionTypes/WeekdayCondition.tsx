import { addWeekdayConditionAsync } from "../../../../requests/automations";
import { WEEKDAYS } from "../conditionOptions";
import BitmaskCondition from "./BitmaskCondition";
import type { ConditionFormProps } from "./ConditionForm";

export default function WeekdayCondition({
  toggleAddNewCondition,
  automationId,
  groupType,
}: ConditionFormProps) {
  return (
    <BitmaskCondition
      automationId={automationId}
      description="Choose the days when this automation is allowed to run."
      names={WEEKDAYS}
      addConditionAsync={(weekdays) =>
        addWeekdayConditionAsync(automationId, groupType, weekdays)
      }
      onSaved={toggleAddNewCondition}
    />
  );
}
