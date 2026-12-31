import { IAutomationEventPayload } from "@sproot/common/automation/IAutomationEventPayload";

export class AutomationEvent {
  triggeredAutomations: Map<number, IAutomationEventPayload>;
  timestamp: Date;

  constructor(
    triggeredAutomations: Map<number, IAutomationEventPayload>,
    timestamp: Date = new Date(),
  ) {
    this.triggeredAutomations = triggeredAutomations;
    this.timestamp = timestamp;
  }
}
