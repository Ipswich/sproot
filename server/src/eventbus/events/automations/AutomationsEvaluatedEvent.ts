import { IAutomationEventPayload } from "@sproot/automation/IAutomationEventPayload";
import { SprootEvent } from "../../IEventBus";
import { Events } from "../Events";

/** Published after each pass over the enabled automations. */
export class AutomationsEvaluatedEvent implements SprootEvent<
  typeof Events.AUTOMATIONS_EVALUATED_EVENT
> {
  readonly type = Events.AUTOMATIONS_EVALUATED_EVENT;

  constructor(
    public readonly payload: AutomationsEvaluatedPayload,
    public readonly occurredAt = new Date(),
    public readonly eventId = crypto.randomUUID() as string,
  ) {}
}

export type AutomationsEvaluatedPayload = {
  /** The automations whose conditions are met, by automation id. */
  triggered: Map<number, IAutomationEventPayload>;
  /** Every automation evaluated in this pass, triggered or not: the enabled ones. */
  evaluated: ReadonlyMap<number, IAutomationEventPayload>;
};
