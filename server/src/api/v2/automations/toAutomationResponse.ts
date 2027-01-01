import { Automation } from "@sproot/common/api/v2/Schemas";

/**
 * Expects `isTriggered` from a running automation. One read from the database counts as not triggered, and so does a
 * disabled one, which keeps the state it had when it was last evaluated.
 */
export function toAutomationResponse(
  automation: Omit<Automation, "triggered"> & { isTriggered?: boolean },
): Automation {
  return {
    id: automation.id,
    name: automation.name,
    operator: automation.operator,
    enabled: automation.enabled,
    triggered: automation.enabled && (automation.isTriggered ?? false),
  };
}
