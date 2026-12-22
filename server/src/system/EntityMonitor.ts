import type { AutomationService } from "../automation/AutomationService";
import type { ISprootDB } from "../database/ISprootDB";
import { observeAutomationsMet, observeEntityNames } from "../telemetry/EntityMetrics";

/** Reports the names of sensors, outputs, subcontrollers and automations, and which automations are met. */
export class EntityMonitor implements Disposable {
  readonly #stopObserving: (() => void)[];

  constructor(
    sprootDB: Pick<ISprootDB, "sensors" | "outputs" | "subcontrollers">,
    automationService: Pick<AutomationService, "getAutomations">,
  ) {
    this.#stopObserving = [
      observeEntityNames({
        getSensorsAsync: () => sprootDB.sensors.getAllAsync(),
        getOutputsAsync: () => sprootDB.outputs.getAllAsync(),
        getSubcontrollersAsync: () => sprootDB.subcontrollers.getAllAsync(),
        getAutomationsAsync: async () => automationService.getAutomations(),
      }),
      observeAutomationsMet(() => automationService.getAutomations()),
    ];
  }

  [Symbol.dispose](): void {
    for (const stop of this.#stopObserving) {
      stop();
    }
  }
}
