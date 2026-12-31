import { Automation } from "@sproot/common/api/v2/Schemas";

/** Expects `isTriggered` from a running automation. One read from the database counts as not triggered. */
export function toAutomationResponse(
  automation: Omit<Automation, "triggered"> & { isTriggered?: boolean },
): Automation {
  return {
    id: automation.id,
    name: automation.name,
    operator: automation.operator,
    enabled: automation.enabled,
    triggered: automation.isTriggered ?? false,
  };
}
