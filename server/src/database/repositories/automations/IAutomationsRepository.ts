import { AutomationConfiguration } from "../../../automation/AutomationConfiguration";
import { AutomationOperator } from "@sproot/common/automation/IAutomation";
import { IOutputActionsRepository } from "./actions/IOutputActionsRepository";
import { INotificationActionsRepository } from "./actions/INotificationActionsRepository";
import type { IConditionsRepository } from "./conditions/IConditionsRepository";

export interface IAutomationsRepository {
  getAllAsync(): Promise<AutomationConfiguration[]>;
  getByIdAsync(automationId: number): Promise<AutomationConfiguration[]>;
  addAsync(name: string, operator: AutomationOperator): Promise<number>;
  updateAsync(
    name: string,
    operator: AutomationOperator,
    id: number,
    enabled: boolean,
  ): Promise<void>;
  deleteAsync(automationId: number): Promise<void>;
  actions: {
    output: IOutputActionsRepository;
    notification: INotificationActionsRepository;
  };
  conditions: IConditionsRepository;
}
