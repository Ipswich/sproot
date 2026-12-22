import { addMonthConditionAsync } from "../../../../requests/automations";
import { MONTHS } from "../conditionOptions";
import BitmaskCondition from "./BitmaskCondition";
import type { ConditionFormProps } from "./ConditionForm";

export default function MonthCondition({
  toggleAddNewCondition,
  automationId,
  groupType,
}: ConditionFormProps) {
  return (
    <BitmaskCondition
      automationId={automationId}
      description="Choose the months when this automation is allowed to run."
      names={MONTHS}
      addConditionAsync={(months) =>
        addMonthConditionAsync(automationId, groupType, months)
      }
      onSaved={toggleAddNewCondition}
    />
  );
}
